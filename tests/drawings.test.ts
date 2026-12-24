import { describe, expect, it } from "vitest";
import { assignDrawings, drawingFor, drawingOf } from "../src/core/drawings.ts";
import * as edit from "../src/core/edit.ts";
import { isEmpty, newCanvas, newProject, type Note, type Stroke, type Vec2 } from "../src/core/model.ts";
import { note, persp, stroke } from "./helpers.ts";

const T0 = Date.parse("2026-12-24T09:00:00Z");
const at = (ms: number) => new Date(T0 + ms).toISOString();
/** A straight line that takes a second to draw. */
const line = (id: string, from: Vec2, to: Vec2, ms: number, more: Partial<Stroke> = {}) =>
  stroke("L", [], { id, time: at(ms), points: [...from, 0.5, 0, ...to, 0.5, 1000], ...more });
const canvas = (size: Vec2, ...strokes: Stroke[]) => newCanvas(newProject(), "View", size, persp, { strokes });

describe("which drawing a stroke joins", () => {
  const size: Vec2 = [1000, 600];
  const first = line("a", [100, 100], [100, 150], 0);
  const joins = (s: Stroke, c = canvas(size, first)) => drawingFor(c, s) === "a";

  it("goes by layer and author", () => {
    expect(joins(line("b", [100, 150], [150, 150], 2000))).toBe(true);
    expect(joins(line("b", [100, 150], [150, 150], 2000, { layer: "M" }))).toBe(false);
    expect(joins(line("b", [100, 150], [150, 150], 2000, { author: "ada" }))).toBe(false);
    expect(drawingFor(canvas(size), first)).toBe("a");
  });
  it("allows a pause of 4 seconds after the drawing's last point", () => {
    expect(joins(line("b", [100, 150], [150, 150], 5000))).toBe(true);
    expect(joins(line("b", [100, 150], [150, 150], 5001))).toBe(false);
    expect(joins(line("b", [100, 150], [150, 150], -1))).toBe(false);
    expect(joins(line("b", [100, 150], [150, 150], 0, { time: "yesterday" }))).toBe(false);
  });
  it("reaches 1.6% of the canvas width between small marks", () => {
    expect(joins(line("b", [116, 100], [116, 150], 2000))).toBe(true);
    expect(joins(line("b", [116.1, 100], [116.1, 150], 2000))).toBe(false);
  });
  it("reaches 13% of the extent of the two together between large ones", () => {
    const tall = canvas(size, line("a", [100, 100], [100, 500], 0));
    expect(joins(line("b", [152, 100], [152, 500], 2000), tall)).toBe(true);
    expect(joins(line("b", [152.1, 100], [152.1, 500], 2000), tall)).toBe(false);
  });
  it("scales with the canvas", () => {
    const big = canvas([4000, 2400], line("a", [400, 400], [400, 600], 0));
    expect(joins(line("b", [464, 400], [464, 600], 2000), big)).toBe(true);
    expect(joins(line("b", [464.4, 400], [464.4, 600], 2000), big)).toBe(false);
  });
  it("counts lines that cross as touching, however far their ends are", () => {
    const wide = canvas(size, line("a", [100, 300], [900, 300], 0));
    expect(joins(line("b", [500, 0], [500, 600], 2000), wide)).toBe(true);
  });
  it("looks at the whole of the last drawing, and at no earlier one", () => {
    const b = line("b", [100, 150], [300, 150], 1500, { drawing: "a" });
    expect(joins(line("c", [100, 95], [90, 90], 3000), canvas(size, first, b))).toBe(true);
    const away = line("b", [800, 500], [800, 550], 1500);
    expect(joins(line("c", [100, 95], [90, 90], 3000), canvas(size, first, away))).toBe(false);
  });
});

it("assigns drawings in the order strokes were drawn, whatever order the file has", () => {
  const strokes = [
    line("a", [100, 100], [100, 150], 0),
    line("b", [100, 150], [150, 150], 2000),
    line("c", [800, 500], [850, 500], 4000),
    line("d", [850, 500], [850, 550], 6000),
  ];
  const drawings = (list: Stroke[]) =>
    Object.fromEntries(assignDrawings(canvas([1000, 600], ...list)).strokes.map((s) => [s.id, s.drawing]));
  expect(drawings(strokes)).toEqual({ a: "a", b: "a", c: "c", d: "c" });
  expect(drawings([strokes[3], strokes[1], strokes[2], strokes[0]])).toEqual(drawings(strokes));
  // The order on the canvas itself stays.
  expect(assignDrawings(canvas([1000, 600], ...strokes.toReversed())).strokes.map((s) => s.id)).toEqual(["d", "c", "b", "a"]);
});

describe("editing drawings and their notes", () => {
  const base = newProject();
  const { project, layer: other } = edit.addLayer(base, "topic");
  const layer = project.layers[0].id;
  const c = newCanvas(project, "View", [1000, 600], persp);
  const p0 = [
    line("a", [100, 100], [100, 150], 0, { layer }),
    line("b", [100, 150], [150, 150], 2000, { layer }),
    line("z", [800, 500], [850, 500], 60_000, { layer }),
  ].reduce((p, s) => edit.addStroke(p, c.id, s), edit.addCanvas(project, c));
  const p = edit.setCanvas(p0, c.id, { notes: [note(layer, { id: "n", drawing: "a", at: [10, 20] }), note(layer, { id: "v" })] });
  const drawings = (q: typeof p) => q.canvases[0].strokes.map((s) => s.drawing);
  const notes = (q: typeof p, get: (n: Note) => unknown) => q.canvases[0].notes.map(get);

  it("settles a new stroke's drawing as it is added", () => {
    expect(drawings(p)).toEqual(["a", "a", "z"]);
  });
  it("leaves the pieces of an erased line in their drawing", () => {
    const q = edit.erase(p, c.id, [125, 150], 5, false);
    expect(q.canvases[0].strokes).toHaveLength(4);
    expect(drawings(q)).toEqual(["a", "a", "a", "z"]);
  });
  it("moves pins with a whole drawing, not with part of one", () => {
    expect(notes(edit.moveStrokes(p, c.id, new Set(["a", "b"]), 5, 7), (n) => n.at)).toEqual([[15, 27], [50, 50]]);
    expect(notes(edit.moveStrokes(p, c.id, new Set(["a", "z"]), 5, 7), (n) => n.at)).toEqual([[10, 20], [50, 50]]);
  });
  it("takes notes along to another layer, and splits off part of a drawing", () => {
    const all = edit.relayerStrokes(p, c.id, new Set(["a", "b"]), other.id);
    expect(drawings(all)).toEqual(["a", "a", "z"]);
    expect(notes(all, (n) => n.layer)).toEqual([other.id, layer]);

    const part = edit.relayerStrokes(p, c.id, new Set(["a", "z"]), other.id);
    const [a, b, z] = part.canvases[0].strokes;
    expect([a.layer, b.layer, z.layer]).toEqual([other.id, layer, other.id]);
    expect([b.drawing, z.drawing]).toEqual(["a", "z"]);
    expect(["a", "b", "z"]).not.toContain(a.drawing);
    expect(notes(part, (n) => n.layer)).toEqual([layer, layer]);

    expect(drawings(edit.relayerStrokes(p, c.id, new Set(["a"]), layer))).toEqual(["a", "a", "z"]);
  });
  it("deletes notes with their layer, and keeps them without their ink", () => {
    expect(edit.removeLayer(p, layer).canvases[0].notes).toEqual([]);
    const bare = edit.removeStrokes(p, c.id, new Set(["a", "b"])).canvases[0];
    expect(bare.notes.map((n) => [n.id, n.drawing, drawingOf(bare, n)])).toEqual([["n", "a", null], ["v", null, null]]);
    expect(drawingOf(p.canvases[0], p.canvases[0].notes[0])).toBe("a");
    const rubbed = edit.erase(edit.erase(p, c.id, [100, 120], 5, true), c.id, [140, 150], 5, true);
    expect(rubbed.canvases[0].strokes.map((s) => s.id)).toEqual(["z"]);
    expect(rubbed.canvases[0].notes).toHaveLength(2);
  });
  it("counts a canvas with only a note as used", () => {
    expect(isEmpty(c)).toBe(true);
    expect(isEmpty({ ...c, notes: [note(layer)] })).toBe(false);
    const blank = { kind: "blank" as const, name: "Sheet", file: null, page: null, size: [1600, 1000] as Vec2, scale: 1 };
    const sheet = edit.addSheets(base, [blank], null);
    const written = edit.setCanvas(sheet, sheet.canvases[0].id, { notes: [note(sheet.layers[0].id)] });
    expect(edit.addSheets(written, [blank], null).canvases).toHaveLength(2);
    expect(edit.addSheets(sheet, [blank], null).canvases).toHaveLength(1);
  });
});
