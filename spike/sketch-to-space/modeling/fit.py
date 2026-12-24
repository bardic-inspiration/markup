"""Measure the building extension from the captured sketches.

    pip install numpy scipy
    python spike/sketch-to-space/modeling/fit.py

This is the step a modeling agent takes after it has read what was drawn: guess a simple shape, keep the
faces the building already fixes, and move the rest until its edges lie on the ink. Each view is fitted alone
first. If the views agree, the reading is probably right; the spread says how loosely it was drawn.
"""
import json
from pathlib import Path
import numpy as np
from scipy.optimize import least_squares

HERE = Path(__file__).parent
DATA = json.loads((HERE / "../fixtures/sketches.json").read_text())
W, H = DATA["size"]
VIEWS = ["View 11", "View 12", "View 13"]


class Camera:
    def __init__(self, pose):
        self.eye = np.array(pose["position"])
        f = np.array(pose["target"]) - self.eye
        self.f = f / np.linalg.norm(f)
        r = np.cross(self.f, pose["up"])
        self.r = r / np.linalg.norm(r)
        self.u = np.cross(self.r, self.f)
        self.k = H / 2 / np.tan(np.radians(pose["fov_deg"]) / 2)

    def at(self, points):
        d = np.asarray(points, float) - self.eye
        z = d @ self.f
        return np.stack([W / 2 + self.k * (d @ self.r) / z, H / 2 - self.k * (d @ self.u) / z], -1)


def dense(p, step=4):
    out = [p[:1]]
    for a, b in zip(p, p[1:]):
        n = max(1, int(np.hypot(*(b - a)) / step))
        out.append(a + (b - a) * np.linspace(0, 1, n + 1)[1:, None])
    return np.concatenate(out)


view = {v["name"]: v for v in DATA["views"]}
camera = {n: Camera(view[n]["pose"]) for n in VIEWS}
ink = {n: [dense(np.array(s["points"], float).reshape(-1, 3)[:, :2]) for s in DATA["strokes"] if s["view"] == view[n]["id"]] for n in VIEWS}
# Which strokes, in drawing order, belong to which part. A person or an agent decides this by looking.
PARTS = {
    "volume": {"View 11": [0, 1, 2], "View 12": [0, 1], "View 13": [0, 1, 2, 3]},
    "roof and plinth": {"View 11": [3, 4, 5], "View 12": [2, 3], "View 13": [4, 5]},
}


def to_segment(p, a, b):
    d = b - a
    t = np.clip(((p - a) @ d) / (d @ d + 1e-9), 0, 1)
    return np.hypot(*(p - a - t[:, None] * d).T)


def miss(name, stroke, edges):
    return np.min([to_segment(stroke, *camera[name].at(np.array(e))) for e in edges], 0)


def volume(q):
    """A box as wide as the bar, standing on its roof. Free: both ends and the top."""
    y0, y1, top = q
    c = [(x, y) for x in (-14.5, -6.1) for y in (y0, y1)]
    up = [((*p, 11.22), (*p, top)) for p in c]
    return up + [((*c[i], top), (*c[j], top)) for i, j in ((0, 1), (2, 3), (0, 2), (1, 3))]


def extension(q):
    """Roof and plinth carried on by the same amount. Free: how far the roof goes."""
    (roof,), out = q, []
    for x0, x1, y0, y1, z in ((-20, 16, 15, roof, 6.37), (-22.4, 18.4, 14.4, roof + 2.4, 1.05), (-22.4, 18.4, 14.4, roof + 2.4, 0)):
        out += [((x0, y0, z), (x0, y1, z)), ((x0, y1, z), (x1, y1, z)), ((x1, y0, z), (x1, y1, z))]
    out += [((x, roof, 6.37), (x, roof, 1.05)) for x in (-20, 16)]
    return out + [((x, roof + 2.4, 0), (x, roof + 2.4, 1.05)) for x in (-22.4, 18.4)]


def fit(shape, start, part, names):
    def error(q):
        edges, out = shape(q), []
        for n in names:
            for i in PARTS[part][n]:
                d = miss(n, ink[n][i], edges)
                out.append(3 * d / np.sqrt(len(d)))
        return np.concatenate(out)

    tries = [least_squares(error, np.array(start) + np.random.default_rng(s).normal(0, 1.5 if s else 0, len(start)), loss="soft_l1") for s in range(6)]
    q = min(tries, key=lambda t: t.cost).x
    px = np.median(np.concatenate([miss(n, ink[n][i], shape(q)) for n in names for i in PARTS[part][n]]))
    return q, px


for part, shape, start, labels in (("volume", volume, [2, 13, 15], "ends at y, top at z"), ("roof and plinth", extension, [21], "roof edge at y")):
    print(f"{part}: {labels}")
    for names in [[n] for n in VIEWS] + [VIEWS]:
        q, px = fit(shape, start, part, names)
        print(f"  {names[0] if len(names) == 1 else 'together':10}", "  ".join(f"{v:6.2f}" for v in q), f"   lines miss the ink by {px:.1f} px")
