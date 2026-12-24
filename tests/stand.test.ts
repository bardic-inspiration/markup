import { describe, expect, it } from "vitest";
import { add, axes, dot, fromNdc, length, mul, project, ray, sub, toNdc } from "../src/core/camera.ts";
import { type Place, read, settle, type Sight } from "../src/core/place/index.ts";
import { newCanvas, newProject, type Canvas, type Pose, type Project, type Slide, type Vec2, type Vec3 } from "../src/core/model.ts";
import { stroke } from "./helpers.ts";
import { LAYER, libraryEdges, over, sightFrom, sightOf, sketched } from "./sketches.ts";

const place = (p: Project, sight: (c: Canvas) => Sight = (c) => sightOf(c.name)) =>
  settle(p, p.canvases.map((c) => read(p, c, sight(c))));

/** A path through corners, with a point every few pixels. */
const path = (...corners: Vec2[]) =>
  corners.flatMap((b, i) => {
    if (!i) return [b];
    const a = corners[i - 1];
    return Array.from({ length: 14 }, (_, k) => [0, 1].map((x) => a[x] + ((b[x] - a[x]) * (k + 1)) / 14));
  });
const withInk = (c: Canvas, points: number[][]): Canvas => ({ ...c, strokes: [stroke(LAYER, points, { id: "ink" })] });
const slid = (c: Canvas, drawing: string, distance: number | null, time = "2026-12-24T12:00:00Z"): Canvas => {
  const slide: Slide = { id: drawing, distance, author: "A", time };
  return { ...c, slides: [...c.slides, slide] };
};

const pointsOf = (c: Canvas, id: string): Vec2[] =>
  c.strokes
    .filter((s) => s.drawing === id)
    .flatMap((s) => Array.from({ length: s.points.length / 4 }, (_, i): Vec2 => [s.points[i * 4], s.points[i * 4 + 1]]));
const inWorld = (q: Place) => q.strokes.flatMap((s) => s.points);
/** Distance along the view axis to the middle of a drawing's box. */
const distanceOf = (c: Canvas, q: Place) =>
  dot(sub(mul(add(q.box.min, q.box.max), 0.5), c.pose.position), axes(c.pose).forward);

/**
 * The drawings of Views 1 to 10 that aren't straight lines and stand upright, with the distance from
 * the eye to their lowest point according to the spike's `ground`. Null runs off the canvas.
 */
const UPRIGHT: [view: string, drawing: string, meters: number | null][] = [
  ["View 1", "om17980780064580", 8.23],
  ["View 1", "om17980780150262", 8.92],
  ["View 1", "om17980780203674", 8.81],
  ["View 1", "om17980780283696", 25.69],
  ["View 1", "om17980780307677", 15.66],
  ["View 1", "om17980780355159", 16.1],
  ["View 2", "om17980692163308", 7.6],
  ["View 2", "om17980692244089", 7.19],
  ["View 2", "om179806923624010", null],
  ["View 3", "om179806926300511", 7.75],
  ["View 3", "om179806926894012", 7.1],
  ["View 5", "om179807813545413", 11.61],
  ["View 5", "om179807814270814", 8.17],
  ["View 5", "om179807814786816", null],
  ["View 5", "om179807815392218", 8.53],
  ["View 7", "om17980790603622", 55.72],
  ["View 8", "om17980790856033", 46.37],
  ["View 10", "om17980791596696", 64.08],
];
const VIEWS = [...new Set(UPRIGHT.map(([view]) => view))];
const canvases = VIEWS.map(sketched);
const library = over(canvases);
const places = place(library);
const canvasOf = (view: string) => canvases.find((c) => c.name === view)!;

describe("standing drawings", () => {
  it("stand where the spike's prototype had them", () => {
    for (const [view, id, meters] of UPRIGHT) {
      const q = places.get(id);
      if (meters === null) {
        expect(q, `${view} ${id}`).toBeUndefined();
        continue;
      }
      expect(q?.how, `${view} ${id}`).toBe("ground");
      const c = canvasOf(view);
      const ink = pointsOf(c, id);
      const low = ink.reduce((best, p, i) => (p[1] > ink[best][1] ? i : best), 0);
      const got = length(sub(inWorld(q!)[low], c.pose.position));
      expect(Math.abs(got - meters), `${view} ${id}: ${got}, not ${meters}`).toBeLessThanOrEqual(0.4);
    }
  });

  it("have all their ink on one plane, on its own sight lines: upright, or flat looking straight down", () => {
    for (const [view, id, meters] of UPRIGHT) {
      if (meters === null) continue;
      const c = canvasOf(view);
      const { plane, lines, support } = places.get(id)!;
      expect(lines).toEqual([]);
      expect(support).toBeGreaterThanOrEqual(0.3);
      // View 10 looks all but straight down.
      expect(plane!.normal[2]).toBe(view === "View 10" ? 1 : 0);
      expect(dot(plane!.normal, sub(c.pose.position, plane!.point))).toBeGreaterThan(0);
      const ink = pointsOf(c, id);
      inWorld(places.get(id)!).forEach((v, i) => {
        expect(Math.abs(dot(sub(v, plane!.point), plane!.normal))).toBeLessThan(1e-6);
        const [x, y] = fromNdc(c.size, project(c.pose, v)!);
        expect(Math.hypot(x - ink[i][0], y - ink[i][1])).toBeLessThan(1e-3);
      });
    }
  });

  it.each(["View 6", "View 9"])("leave a flat oval in the low %s unplaced", (view) => {
    const c = sketched(view);
    const ovals = [...new Set(c.strokes.map((s) => s.drawing))].filter((id) => {
      const p = pointsOf(c, id);
      const size = (i: number) => Math.max(...p.map((v) => v[i])) - Math.min(...p.map((v) => v[i]));
      return size(1) < size(0) * 0.62;
    });
    expect(ovals.length).toBeGreaterThan(0);
    const got = place(over([c]));
    for (const id of ovals) expect(got.has(id)).toBe(false);
  });

  it("are at least 0.62 times as tall as wide", () => {
    // Loops standing on the ground in View 1, a hundred pixels wide.
    const loop = (tall: number) =>
      withInk(sketched("View 1"), path([200, 630], [250, 630 - tall], [300, 630 - tall], [250, 630], [200, 630]));
    expect(place(over([loop(61)])).size).toBe(0);
    expect([...place(over([loop(63)])).values()].map((q) => q.how)).toEqual(["ground"]);
  });
});

describe("one thin line", () => {
  // Down to the ground in View 1, along no edge, and not quite upright.
  const line = path([215, 500], [200, 630]);
  it("doesn't stand on the ground", () => {
    expect(place(over([withInk(sketched("View 1"), line)])).size).toBe(0);
  });
  it("does as part of a drawing of two", () => {
    const c = withInk(sketched("View 1"), line);
    const more = stroke(LAYER, path([260, 500], [245, 625]), { id: "more", drawing: "ink" });
    expect(place(over([{ ...c, strokes: [...c.strokes, more] }])).get("ink")?.how).toBe("ground");
  });
  it("doesn't lie on it, looking straight down", () => {
    const pose: Pose = { projection: "perspective", position: [-2, 3, 60], target: [-2, 3, 0], up: [0, 1, 0], fov_deg: 45, aspect: 1.6, shift: [0, 0] };
    const c = withInk(newCanvas(newProject(), "Top", [1600, 1000], pose), path([700, 430], [860, 570]));
    expect(place(over([c]), () => sightFrom(pose)).size).toBe(0);
  });
});

describe("a surface to stand on", () => {
  /** Ten above the ground at 0, looking level to the north. The horizon is in the middle of the canvas. */
  const level: Pose = { projection: "perspective", position: [0, -20, 10], target: [0, 0, 10], up: [0, 0, 1], fov_deg: 50, aspect: 1.6, shift: [0, 0] };
  const SIZE: Vec2 = [1600, 1000];
  /** The lowest point of a loop that is no straight line. */
  const LOW: Vec2 = [800, 800];
  const loop = (cy = LOW[1] - 60) =>
    Array.from({ length: 41 }, (_, i) => [LOW[0] + 45 * Math.sin((i * Math.PI) / 20), cy + 60 * Math.cos((i * Math.PI) / 20)]);
  type Surface = { point: Vec3; normal: Vec3 };
  const flat = (z: number): Surface => ({ point: [0, 0, z], normal: [0, 0, 1] });
  /** Turned this many degrees from flat, sideways to the view. */
  const tilted = (degrees: number): Surface => {
    const a = (degrees * Math.PI) / 180;
    return { point: [0, 0, 0], normal: [Math.sin(a), 0, Math.cos(a)] };
  };
  /** A wall square to the view, this far away. */
  const wall = (distance: number): Surface => ({ point: [0, distance - 20, 0], normal: [0, 1, 0] });
  /** The drawing's place, with the surface that `at` gives for each pixel behind it. */
  const on = (at: (x: number, y: number) => Surface | null, { pose = level, cy }: { pose?: Pose; cy?: number } = {}) => {
    const c = withInk(newCanvas(newProject(), "View", SIZE, pose), loop(cy));
    const depth = (x: number, y: number) => {
      const s = at(x, y);
      if (!s) return Infinity;
      const r = ray(pose, toNdc(SIZE, x, y));
      const d = dot(sub(s.point, r.origin), s.normal) / dot(r.direction, s.normal);
      return d > 0 ? d : Infinity;
    };
    return place(over([c]), () => ({ edges: libraryEdges, depth })).get("ink");
  };

  it("tilts 37 degrees at most", () => {
    expect(on(() => tilted(36))?.how).toBe("ground");
    expect(on(() => tilted(38))).toBeUndefined();
  });

  it("is within 9 pixels of the lowest point", () => {
    const from = (gap: number) => on((x) => (x > LOW[0] + gap ? flat(0) : null));
    expect(from(7)?.how).toBe("ground");
    expect(from(12)).toBeUndefined();
  });

  it("is up to 44 pixels below the face of a low step", () => {
    const below = (gap: number) => on((_, y) => (y > LOW[1] + gap ? flat(0) : wall(28)));
    expect(below(30)?.how).toBe("ground");
    expect(below(50)).toBeUndefined();
  });

  it("is within 15% of that face's distance", () => {
    // Where the ground begins, 20 pixels down, the view sees it this far away.
    const begins = 10 / -(ray(level, toNdc(SIZE, LOW[0], LOW[1] + 21)).direction[2]);
    const behind = (share: number) => on((_, y) => (y > LOW[1] + 20 ? flat(0) : wall(begins * share)));
    for (const share of [0.9, 1.1]) expect(behind(share)?.how).toBe("ground");
    for (const share of [0.8, 1.3]) expect(behind(share)).toBeUndefined();
  });

  it("shows its upper side: a ceiling seen from below isn't one", () => {
    // Above the horizon, so the view sees the plane from below.
    expect(on(() => flat(16), { cy: 240 })).toBeUndefined();
    const above: Pose = { ...level, position: [0, -20, 30], target: [0, 0, 18] };
    expect(on(() => flat(16), { pose: above, cy: 740 })?.how).toBe("ground");
  });
});

it("lays a drawing flat on the surface under its middle, looking straight down", () => {
  const pose: Pose = {
    projection: "perspective",
    position: [-2, 3, 60],
    target: [-2, 3, 0],
    up: [0, 1, 0],
    fov_deg: 45,
    aspect: 1.6,
    shift: [0, 0],
  };
  // A wide oval, over the roof.
  const oval = Array.from({ length: 41 }, (_, i) => [
    800 + 90 * Math.cos((i * Math.PI) / 20),
    500 + 30 * Math.sin((i * Math.PI) / 20),
  ]);
  const c = withInk(newCanvas(newProject(), "Top", [1600, 1000], pose, { id: "top" }), oval);
  const under = sightFrom(pose);
  const [q] = place(over([c]), () => under).values();
  expect(q.how).toBe("ground");
  expect(q.plane!.normal).toEqual([0, 0, 1]);
  const roof = pose.position[2] - under.depth(800, 500);
  expect(roof).toBeGreaterThan(1);
  for (const v of inWorld(q)) expect(Math.abs(v[2] - roof)).toBeLessThan(0.05);
});

/** Drawn up from a corner of the library's roof, at (-20, -9, 6.37). */
const FRAME = path([490, 625], [490, 520], [640, 508], [648, 628]);
/** The same, over the sky, where it touches nothing. */
const LOOSE = FRAME.map(([x, y]) => [x + 500, y - 480]);

describe("a distance set by hand", () => {
  const cases: [name: string, how: string | undefined, canvas: Canvas, drawing: string][] = [
    ["placed by lines", "edges", withInk(sketched("View 13"), FRAME), "ink"],
    ["placed by the ground", "ground", sketched("View 1"), "om17980780064580"],
    ["lines not placed", undefined, withInk(sketched("View 13"), LOOSE), "ink"],
    ["not placed", undefined, sketched("View 9"), "om17980791266305"],
  ];

  it.each(cases)("puts the middle of the box there: %s", (_, how, c, drawing) => {
    const before = place(over([c])).get(drawing);
    expect(before?.how).toBe(how);
    for (const distance of [6, 45]) {
      const q = place(over([slid(c, drawing, distance)])).get(drawing)!;
      expect([q.how, q.support]).toEqual(["hand", 1]);
      expect(Math.abs(distanceOf(c, q) / distance - 1)).toBeLessThan(0.001);
      const ink = pointsOf(c, drawing);
      inWorld(q).forEach((v, i) => {
        const [x, y] = fromNdc(c.size, project(c.pose, v)!);
        expect(Math.hypot(x - ink[i][0], y - ink[i][1])).toBeLessThan(1e-3);
      });
      // The same shape, larger the farther it is.
      if (!before) continue;
      const k = distance / distanceOf(c, before);
      inWorld(before).forEach((v, i) => {
        const moved = add(c.pose.position, mul(sub(v, c.pose.position), k));
        expect(length(sub(inWorld(q)[i], moved))).toBeLessThan(1e-6);
      });
    }
  });

  it.each(cases)("changes nothing once it is reset: %s", (_, __, c, drawing) => {
    const reset = slid(slid(c, drawing, 20, "2026-12-01T00:00:00Z"), drawing, null);
    expect(place(over([reset]))).toEqual(place(over([c])));
  });

  it("gives a drawing with no shape a plane facing the eye", () => {
    const c = sketched("View 9");
    const q = place(over([slid(c, "om17980791266305", 30)])).get("om17980791266305")!;
    expect(q.lines).toEqual([]);
    const { forward } = axes(c.pose);
    expect(dot(q.plane!.normal, forward)).toBeCloseTo(-1);
    for (const v of inWorld(q)) expect(dot(sub(v, q.plane!.point), forward)).toBeCloseTo(0);
  });

  it("supports the same lines in another view", () => {
    // Lines in the air, which nothing places. The other view shows them where they would be.
    const first = slid(withInk(sketched("View 13"), LOOSE), "ink", 40);
    const { lines } = place(over([first])).get("ink")!;
    // View 13 again, from eight meters to the side.
    const { pose, size } = sketched("View 13");
    const aside = mul(axes(pose).right, 8);
    const moved: Pose = { ...pose, position: add(pose.position, aside), target: add(pose.target, aside) };
    const other = newCanvas(newProject(), "Aside", size, moved, { id: "aside", name: "Aside" });
    const sight = sightFrom(moved);
    const sights = (c: Canvas) => (c.id === "aside" ? sight : sightOf(c.name));
    const second: Canvas = {
      ...other,
      strokes: lines.map((l, i) => {
        const [a, b] = [l.from, l.to].map((v) => fromNdc(other.size, project(other.pose, v as Vec3)!));
        return stroke(LAYER, path(a, b), { id: `again-${i}`, drawing: "again" });
      }),
    };
    expect(place(over([second]), sights).get("again")).toBeUndefined();
    const both = place(over([first, second]), sights).get("again")!;
    expect(both.how).toBe("views");
    const ends = lines.flatMap((l) => [l.from, l.to]);
    for (const l of both.lines) {
      for (const v of [l.from, l.to]) expect(Math.min(...ends.map((w) => length(sub(v, w))))).toBeLessThan(1);
    }
  });
});
