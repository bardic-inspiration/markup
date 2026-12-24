/** The sketches in `fixtures/sketches`, over the example library they were drawn on. */

import { readFileSync } from "node:fs";
import { axes, dot, fromNdc, project, sub } from "../src/core/camera.ts";
import type { Sight } from "../src/core/place/index.ts";
import { newCanvas, newProject, type Canvas, type Pose, type Project, type Stroke, type Vec2, type Vec3 } from "../src/core/model.ts";
import { buildEdges, type ModelMesh, sharpEnds } from "../src/scene/mesh.ts";
import { flatten, readModel } from "../src/scene/models.ts";
import { stroke } from "./helpers.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url));

interface Captured {
  size: Vec2;
  views: { id: string; name: string; pose: Omit<Pose, "shift"> }[];
  strokes: { id: string; view: string; group: string; points: number[] }[];
}
const captured: Captured = JSON.parse(read("fixtures/sketches/sketches.json").toString());
export const expected = JSON.parse(read("fixtures/sketches/expected.json").toString());

export const LAYER = "layer-sketch";

/** One of the captured views as a canvas. */
export function sketched(name: string): Canvas {
  const v = captured.views.find((x) => x.name === name)!;
  const strokes = captured.strokes
    .filter((s) => s.view === v.id)
    .map((s): Stroke => {
      const points = Array.from({ length: s.points.length / 3 }, (_, i) => s.points.slice(i * 3, i * 3 + 3));
      return stroke(LAYER, points, { id: s.id, drawing: s.group });
    });
  return newCanvas(newProject(), "View", captured.size, { ...v.pose, shift: [0, 0] } as Pose, { id: name, name, strokes });
}

/** A project with the library, holding these canvases. */
export function over(canvases: Canvas[]): Project {
  const p = newProject();
  return {
    ...p,
    layers: [{ ...p.layers[0], id: LAYER }],
    bases: [{ id: "library", kind: "model", name: "Library", file: "bases/library.glb", up_axis: "Y" }],
    canvases,
  };
}

const mesh = flatten(await readModel("library.glb", read("../examples/library.markup/bases/library.glb")), "Y");
export const libraryEdges: Float32Array = sharpEnds(buildEdges(mesh)).ends;

/** Distance to the model at every pixel. The app asks the graphics card; this does it by hand. */
function depthPicture(m: ModelMesh, pose: Pose, size: Vec2): Float32Array {
  const [w, h] = size;
  const parallel = pose.projection === "parallel";
  // A parallel view shows what is behind its eye as well.
  const near = parallel ? -Infinity : 0.3;
  const out = new Float32Array(w * h).fill(Infinity);
  const { forward } = axes(pose);
  const depthOf = (v: Vec3) => dot(sub(v, pose.position), forward);
  /** Pixel and depth. */
  const see = (v: Vec3): Vec3 => [...fromNdc(size, project(pose, v)!), depthOf(v)];
  const n = m.position.length / 3;
  const points = Array.from({ length: n }, (_, i): Vec3 => [m.position[i * 3], m.position[i * 3 + 1], m.position[i * 3 + 2]]);
  const depths = points.map(depthOf);
  const seen = points.map((v, i) => (depths[i] >= near ? see(v) : null));

  const fill = (a: Vec3, b: Vec3, c: Vec3) => {
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (Math.abs(area) < 1e-9) return;
    const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])));
    const x1 = Math.min(w - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
    const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])));
    const y1 = Math.min(h - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        const u = ((b[0] - px) * (c[1] - py) - (c[0] - px) * (b[1] - py)) / area;
        const v = ((c[0] - px) * (a[1] - py) - (a[0] - px) * (c[1] - py)) / area;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const s = 1 - u - v;
        const d = parallel ? u * a[2] + v * b[2] + s * c[2] : 1 / (u / a[2] + v / b[2] + s / c[2]);
        if (d < out[y * w + x]) out[y * w + x] = d;
      }
    }
  };
  for (let t = 0; t < m.index.length; t += 3) {
    const ids = [m.index[t], m.index[t + 1], m.index[t + 2]];
    const [a, b, c] = ids.map((i) => seen[i]);
    if (a && b && c) {
      fill(a, b, c);
      continue;
    }
    if (!a && !b && !c) continue;
    // Cut off what is behind the eye.
    const kept: Vec3[] = [];
    ids.forEach((i, k) => {
      const j = ids[(k + 1) % 3];
      if (seen[i]) kept.push(seen[i]);
      if (!seen[i] === !seen[j]) return;
      const at = (near - depths[i]) / (depths[j] - depths[i]);
      kept.push(see(points[i].map((v, x) => v + (points[j][x] - v) * at) as Vec3));
    });
    for (let k = 1; k + 1 < kept.length; k++) fill(kept[0], kept[k], kept[k + 1]);
  }
  return out;
}

/** What a view of the library from `pose` sees. Its depth picture is worked out once, when first asked for. */
export function sightFrom(pose: Pose, size: Vec2 = captured.size): Sight {
  const [w, h] = size;
  let picture: Float32Array | undefined;
  return {
    edges: libraryEdges,
    depth(x, y) {
      [x, y] = [Math.floor(x), Math.floor(y)];
      if (x < 0 || y < 0 || x >= w || y >= h) return Infinity;
      picture ??= depthPicture(mesh, pose, size);
      return picture[y * w + x];
    },
  };
}

const sights = new Map<string, Sight>();

/** What a captured view sees of the library. */
export function sightOf(name: string): Sight {
  const v = captured.views.find((x) => x.name === name)!;
  let sight = sights.get(name);
  if (!sight) sights.set(name, (sight = sightFrom({ ...v.pose, shift: [0, 0] } as Pose)));
  return sight;
}
