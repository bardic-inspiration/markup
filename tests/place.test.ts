import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { add, fromNdc, length, mul, project, sub, throughWindow } from "../src/core/camera.ts";
import { type Place, read, settle, type Sight } from "../src/core/place/index.ts";
import { frameOf } from "../src/core/place/frame.ts";
import { type Canvas, type Layer, newCanvas, newLayer, newProject, type Pose, type Project, type Vec2, type Vec3 } from "../src/core/model.ts";
import { stroke } from "./helpers.ts";
import { expected, LAYER, libraryEdges, over, sightFrom, sightOf, sketched } from "./sketches.ts";

const EXTENSION = ["View 11", "View 12", "View 13"];
const place = (p: Project, sight: (c: Canvas) => Sight = (c) => sightOf(c.name)) =>
  settle(p, p.canvases.map((c) => read(p, c, sight(c))));

/** A path through corners, with a point every few pixels. */
const path = (...corners: Vec2[]) =>
  corners.flatMap((b, i) => {
    if (!i) return [b];
    const a = corners[i - 1];
    return Array.from({ length: 14 }, (_, k) => [0, 1].map((x) => a[x] + ((b[x] - a[x]) * (k + 1)) / 14));
  });
/** Drawn up from a corner of the library's roof, at (-20, -9, 6.37). */
const FRAME = path([490, 625], [490, 520], [640, 508], [648, 628]);
const withInk = (c: Canvas, points: number[][]): Canvas => ({ ...c, strokes: [stroke(LAYER, points, { id: "ink" })] });
const framed = () => withInk(sketched("View 13"), FRAME);

const extension = over(EXTENSION.map(sketched));
const places = place(extension);

const part = expected.scenes.find((s: { name: string }) => s.name === "Building extension").parts;
const share = (l: number[], p: number) => [...l].sort((a, b) => a - b)[Math.min(l.length - 1, Math.floor(l.length * p))];
const within = (got: number, want: number, by: number) => expect(Math.abs(got - want), `${got}, not ${want}`).toBeLessThanOrEqual(by);

/** Ends of the lines drawn longer than 40 pixels, as the spike measured them. */
function longEnds(c: Canvas, lines: Place["lines"]): Vec3[] {
  const px = (v: Vec3) => fromNdc(c.size, project(c.pose, v)!);
  return lines.flatMap((l) => {
    const [a, b] = [px(l.from), px(l.to)];
    return Math.hypot(a[0] - b[0], a[1] - b[1]) > 40 ? [l.from, l.to] : [];
  });
}

describe("the extension sketched in three views", () => {
  it("is placed, every drawing and every piece", () => {
    const drawings = new Set(extension.canvases.flatMap((c) => c.strokes.map((s) => s.drawing)));
    expect(new Set(places.keys())).toEqual(drawings);
    for (const c of extension.canvases) {
      for (const s of c.strokes) {
        const lines = places.get(s.drawing)!.lines;
        expect(lines.some((l) => l.stroke === s.id), `${c.name} ${s.id}`).toBe(true);
      }
    }
    for (const p of places.values()) expect(p.support).toBeGreaterThanOrEqual(0.3);
  });

  it.each(EXTENSION)("has the volume where it was drawn in %s", (name) => {
    const c = extension.canvases.find((x) => x.name === name)!;
    const { strokes, measured } = part.volume;
    const lines = [...places.values()].filter((p) => p.canvas === name).flatMap((p) => p.lines);
    const ends = longEnds(c, lines.filter((l) => strokes.includes(l.stroke)));
    within(share(ends.map((v) => v[2]), 0.02), measured.z[0], 0.8);
    within(share(ends.map((v) => v[2]), 0.9), measured.z[1], 1.3);
    within(share(ends.map((v) => v[1]), 0.95), measured.y[1], 1.5);
  });

  it("has the roof between its known ends", () => {
    // The foundation, in the same drawing, runs on past the roof.
    const roof = ["m17980894636463", "m17980894743624", "m17980894888046"];
    const x = [...places.values()].flatMap((p) => p.lines).filter((l) => roof.includes(l.stroke)).flatMap((l) => [l.from[0], l.to[0]]);
    within(Math.min(...x), expected.known.roof.x[0], 0.6);
    within(Math.max(...x), expected.known.roof.x[1], 0.6);
  });

  it("gives every point of every stroke, on its own sight line and inside the box", () => {
    for (const c of extension.canvases) {
      for (const s of c.strokes) {
        const { box, strokes } = places.get(s.drawing)!;
        const { points } = strokes.find((x) => x.id === s.id)!;
        expect(points.length).toBe(s.points.length / 4);
        points.forEach((v, i) => {
          const [x, y] = fromNdc(c.size, project(c.pose, v)!);
          expect(Math.hypot(x - s.points[i * 4], y - s.points[i * 4 + 1])).toBeLessThan(1e-3);
          expect(v.every((n, k) => n >= box.min[k] && n <= box.max[k])).toBe(true);
        });
      }
    }
  });

  it("settles the same way again from the same readings", () => {
    const readings = extension.canvases.map((c) => read(extension, c, sightOf(c.name)));
    const before = structuredClone(readings.map((r) => r.seen!.drawings));
    expect(settle(extension, readings)).toEqual(places);
    expect(readings.map((r) => r.seen!.drawings)).toEqual(before);
    expect(settle(extension, readings)).toEqual(places);
  });
});

it("places a clean frame drawn up from a roof corner", () => {
  const [p] = place(over([framed()])).values();
  expect(p.how).toBe("edges");
  const off = p.lines.flatMap((l) => [l.from, l.to]).map((v) => length(sub(v, [-20, -9, 6.37])));
  expect(Math.min(...off)).toBeLessThan(0.2);
});

describe("the same sketches, described another way", () => {
  /** The world changed by `f`, which keeps directions right-angled, with lengths `k` times as long. */
  function changed(f: (v: Vec3) => Vec3, k: number) {
    const edges = new Float32Array(libraryEdges.length);
    for (let i = 0; i < edges.length; i += 3) edges.set(f([libraryEdges[i], libraryEdges[i + 1], libraryEdges[i + 2]]), i);
    return {
      canvas: (c: Canvas): Canvas => ({ ...c, pose: { ...c.pose, position: f(c.pose.position), target: f(c.pose.target) } }),
      // The picture stays the same, so its depths do but for their unit.
      sight: (c: Canvas): Sight => ({ edges, depth: (x, y) => sightOf(c.name).depth(x, y) * k }),
    };
  }
  // Lines, and drawings that stand on the ground.
  const originals = [extension, over([framed()]), over([sketched("View 1")])];

  function same(change: (c: Canvas) => Canvas, sight: (c: Canvas) => Sight, back: (v: Vec3) => Vec3) {
    for (const p of originals) {
      const [want, got] = [place(p), place({ ...p, canvases: p.canvases.map(change) }, sight)];
      expect([...got.keys()]).toEqual([...want.keys()]);
      for (const [id, a] of want) {
        const b = got.get(id)!;
        expect(b.how).toBe(a.how);
        expect(b.lines.length).toBe(a.lines.length);
        const pairs = [
          ...a.lines.flatMap((l, i) => [[l.from, b.lines[i].from], [l.to, b.lines[i].to]]),
          ...a.strokes.flatMap((s, i) => s.points.map((v, k) => [v, b.strokes[i].points[k]])),
        ];
        // A surface is read off pixels, so one seen at a grazing angle far off can be a pixel's worth out.
        expect(Math.max(...pairs.map(([v, w]) => length(sub(v, back(w)))))).toBeLessThan(a.how === "ground" ? 0.4 : 0.05);
      }
    }
  }

  it.each([30, 17])("turned %i degrees", (degrees) => {
    const turn = (d: number) => ([x, y, z]: Vec3): Vec3 => {
      const [c, s] = [Math.cos((d * Math.PI) / 180), Math.sin((d * Math.PI) / 180)];
      return [c * x - s * y, s * x + c * y, z];
    };
    const { canvas, sight } = changed(turn(degrees), 1);
    same(canvas, sight, turn(-degrees));
  });

  it.each([["at 1:100", 0.01], ["in millimeters", 1000]])("%s", (_, k) => {
    const { canvas, sight } = changed((v) => v.map((n) => n * k) as Vec3, k);
    same(canvas, sight, (v) => v.map((n) => n / k) as Vec3);
  });

  const moved = (c: Canvas, f: (x: number, y: number) => Vec2) =>
    c.strokes.map((s) => ({ ...s, points: s.points.map((v, i) => (i % 4 > 1 ? v : f(s.points[i - (i % 4)], s.points[i - (i % 4) + 1])[i % 4])) }));

  it("through a shifted lens", () => {
    const [dx, dy] = [130, -90];
    same(
      (c) => {
        const pose = throughWindow(c.pose, c.size, { scale: 1, x: dx, y: dy }, c.size);
        expect(pose.shift.every((v) => Math.abs(v) > 0.1)).toBe(true);
        return { ...c, pose, strokes: moved(c, (x, y) => [x + dx, y + dy]) };
      },
      (c) => ({ edges: libraryEdges, depth: (x, y) => sightOf(c.name).depth(x - dx, y - dy) }),
      (v) => v,
    );
  });

  it("on a canvas half as wide", () => {
    same(
      (c) => ({ ...c, size: [c.size[0] / 2, c.size[1] / 2], strokes: moved(c, (x, y) => [x / 2, y / 2]) }),
      (c) => ({ edges: libraryEdges, depth: (x, y) => sightOf(c.name).depth(x * 2, y * 2) }),
      (v) => v,
    );
  });
});

describe("what isn't placed", () => {
  it.each(["View 7", "View 9", "View 10"])("by lines: %s, which isn't straight lines", (name) => {
    const p = over([sketched(name)]);
    expect(read(p, p.canvases[0], sightOf(name)).seen!.drawings.flatMap((d) => d.pieces)).toEqual([]);
    for (const q of place(p).values()) expect([q.how, q.lines]).toEqual(["ground", []]);
  });

  it("a drawing with no edge near it", () => {
    const c = framed();
    const lonely = over([withInk(c, FRAME.map(([x, y]) => [x + 500, y - 480]))]);
    // It is read as lines, but touches nothing, not even with its lowest point.
    expect(read(lonely, lonely.canvases[0], sightOf(c.name)).seen!.drawings.length).toBe(1);
    expect(place(lonely).size).toBe(0);
  });

  it("anything on a sheet, or without a model", () => {
    const c = framed();
    expect(place(over([{ ...c, base: "sheet" }])).size).toBe(0);
    expect(place({ ...over([c]), bases: [] }).size).toBe(0);
    expect(place(over([c]), () => ({ edges: new Float32Array(), depth: () => Infinity })).size).toBe(0);
  });
});

it("lets drawings support each other only when they can be seen together", () => {
  // A fragment in View 13 that only the other two views place.
  const fragment = "om179808957597316";
  const on = (other: Layer, own: Layer) => {
    const canvases = extension.canvases.map((c) => ({
      ...c,
      strokes: c.strokes.map((s) => ({ ...s, layer: c.name === "View 13" ? own.id : other.id })),
    }));
    return place({ ...extension, layers: [other, own], canvases }).get(fragment)?.how;
  };
  expect(on(newLayer("A", "option", "roof"), newLayer("B", "option", "roof"))).toBeUndefined();
  expect(on(newLayer("A", "option", "roof"), newLayer("B", "option", "yard"))).toBe("views");
  expect(on(newLayer("A", "option", "roof"), newLayer("B", "topic"))).toBe("views");
});

it("doesn't let two drawings hold each other up", () => {
  // A frame in the air over the hill, drawn alike in two views. By chance each view's lines pass edges
  // of the model behind them, enough to try the other view's distance but not to hold there.
  const air: Vec3[] = [[-6.5, 7, 11], [-6.5, 7, 14], [-6.5, 20, 14], [-6.5, 20, 11]];
  const size: Vec2 = [800, 500];
  const views = [[-55, -40, 25], [-55, 25, 20]].map((position, i): Canvas => {
    const pose: Pose = { projection: "perspective", position: position as Vec3, target: [-10, -3, 5], up: [0, 0, 1], fov_deg: 45, aspect: 1.6, shift: [0, 0] };
    const ink = air.flatMap((b, k) => (k ? Array.from({ length: 14 }, (_, n) => add(air[k - 1], mul(sub(b, air[k - 1]), (n + 1) / 14))) : [b]));
    const id = `view-${i}`;
    return newCanvas(newProject(), "View", size, pose, { id, name: id, strokes: [stroke(LAYER, ink.map((v) => fromNdc(size, project(pose, v)!)), { id: `ink-${i}` })] });
  });
  const sights = new Map(views.map((c) => [c.id, sightFrom(c.pose, size)]));
  expect(place(over(views), (c) => sights.get(c.id)!).size).toBe(0);
});

describe("the directions of a model", () => {
  const degrees = (d: number): Vec3 => [Math.cos((d * Math.PI) / 180), Math.sin((d * Math.PI) / 180), 0];
  const edges = (...ways: [degrees: number, length: number][]) =>
    Float32Array.from(ways.flatMap(([d, l]) => [0, 0, 0, ...degrees(d).map((v) => v * l)]));

  it("are its strongest right-angled pair", () => {
    const f = frameOf(edges([20, 5], [110, 4], [65, 6]))!;
    expect(length(sub(f.turn(degrees(20)), [1, 0, 0]))).toBeLessThan(1e-6);
  });
  it("are the world's when no pair holds a fifth", () => {
    const f = frameOf(edges(...Array.from({ length: 9 }, (_, i): [number, number] => [5 + i * 10, 1])))!;
    expect(f.turn([1, 0, 0]).map(Math.abs)).toEqual([1, 0, 0]);
  });
});

it("places without three.js or the DOM", () => {
  const folder = new URL("../src/core/place/", import.meta.url);
  for (const file of readdirSync(folder)) {
    const code = readFileSync(new URL(file, folder), "utf8");
    expect([...code.matchAll(/from "([^"]+)"/g)].every((m) => /^\.\.?\/[a-z]+\.ts$/.test(m[1])), file).toBe(true);
    expect(code).not.toMatch(/\b(document|window|HTML\w*Element)\b/);
  }
});
