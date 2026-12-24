import { describe, expect, it } from "vitest";
import { assignDrawings, drawingFor, drawingOf } from "../src/core/drawings.ts";
import * as edit from "../src/core/edit.ts";
import { Store } from "../src/core/store.ts";
import { preview } from "../src/core/export/index.ts";
import { isBlankSheet, isEmpty, isUntouched, newCanvas, newProject, type Note, type Stroke, type Vec2 } from "../src/core/model.ts";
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
    // So there is something to save, the way out keeps it, and the start screen stays away.
    expect([isUntouched(sheet), isBlankSheet(sheet)]).toEqual([true, true]);
    expect([isUntouched(written), isBlankSheet(written)]).toEqual([false, false]);
    const { id } = sheet.canvases[0];
    expect(edit.dropEmpty(sheet, id).canvases).toHaveLength(0);
    expect(edit.dropEmpty(written, id)).toBe(written);
  });
  it("starts only on one blank sheet", () => {
    const sheet = { kind: "blank" as const, name: "Sheet", file: null, page: null, size: [1600, 1000] as Vec2, scale: 1 };
    const one = edit.addSheets(base, [sheet], null);
    expect(isBlankSheet({ ...one, canvases: [...one.canvases, { ...c, id: "view" }] })).toBe(false);
    const image = edit.addSheets(base, [{ ...sheet, kind: "image", file: "bases/a.png" }], null);
    expect([isUntouched(image), isBlankSheet(image)]).toEqual([false, false]);
    expect(isBlankSheet(base)).toBe(false);
  });
  it("shows notes in the saved picture of a canvas, but for those on hidden layers", async () => {
    const { project, layer: top } = edit.addLayer(base, "topic");
    const noted = { ...c, strokes: [line("a", [0, 0], [9, 9], 0, { layer })], notes: [note(layer, { id: "seen" }), note(top.id, { id: "hidden" })] };
    const drawn: string[][] = [];
    const composite = async (_: unknown, strokes: Stroke[], notes: Note[]) => {
      drawn.push([...strokes, ...notes].map((x) => x.id));
      return new Uint8Array();
    };
    await preview({ composite }, edit.showLayer(project, top.id, false), noted);
    expect(drawn).toEqual([["a", "seen"]]);
  });
});

describe("picking, splitting and joining", () => {
  const { project, layer: other } = edit.addLayer(newProject(), "topic");
  const layer = project.layers[0].id;
  const c = newCanvas(project, "View", [1000, 600], persp);
  // Two drawings, "a" of two lines and "z" of one, and "m" on another layer.
  const p0 = [
    line("a", [100, 100], [100, 150], 0, { layer }),
    line("b", [100, 150], [150, 150], 2000, { layer }),
    line("z", [800, 500], [850, 500], 60_000, { layer }),
    line("m", [500, 100], [500, 150], 120_000, { layer: other.id }),
  ].reduce((p, s) => edit.addStroke(p, c.id, s), edit.addCanvas(project, c));
  const p = edit.setCanvas(p0, c.id, {
    notes: [note(layer, { id: "na", drawing: "a" }), note(layer, { id: "nz", drawing: "z" }), note(layer, { id: "v" })],
    slides: [
      { id: "a", distance: 5, author: "", time: at(1) },
      { id: "z", distance: 9, author: "", time: at(2) },
    ],
  });
  const only = (q: typeof p) => q.canvases[0];
  const drawings = (q: typeof p) => only(q).strokes.map((s) => s.drawing);
  const set = (...ids: string[]) => new Set(ids);

  it("picks a drawing with a tap, and its line with a second", () => {
    const tap = (selected: Set<string>, x: number, y: number) => edit.pick(p, only(p), selected, [x, y], 6);
    expect(tap(set(), 100, 120)).toEqual(set("a", "b"));
    expect(tap(set("a", "b"), 100, 120)).toEqual(set("a"));
    expect(tap(set("a"), 100, 120)).toEqual(set("a", "b"));
    expect(tap(set("a", "b"), 825, 500)).toEqual(set("z"));
    expect(tap(set("a", "b", "z"), 100, 120)).toEqual(set("a", "b"));
    expect(tap(set("a"), 300, 300)).toBeNull();
    const hidden = edit.showLayer(p, other.id, false);
    expect(edit.pick(hidden, only(hidden), set(), [500, 120], 6)).toBeNull();
  });
  it("picks the line on top where drawings cross", () => {
    const q = edit.addStroke(p, c.id, line("top", [800, 480], [800, 520], 200_000, { layer }));
    expect(edit.pick(q, only(q), set(), [800, 500], 6)).toEqual(set("top"));
  });
  it("lassoes lines, not drawings", () => {
    const loop: Vec2[] = [[80, 80], [120, 80], [120, 130], [120, 155], [80, 155]];
    expect(edit.lasso(p, only(p), loop)).toEqual(set("a"));
  });

  it("splits part of a drawing off under a new id, without its notes or slide", () => {
    const q = edit.splitDrawing(p, c.id, set("b"));
    const [a, b, z, m] = drawings(q);
    expect([a, z, m]).toEqual(["a", "z", "m"]);
    expect(["a", "b", "z", "m"]).not.toContain(b);
    expect(only(q).notes).toEqual(only(p).notes);
    expect(only(q).slides).toEqual(only(p).slides);
  });
  it("splits only part of one drawing", () => {
    for (const ids of [set(), set("a", "b"), set("z"), set("b", "z")]) {
      expect(edit.canSplit(only(p), ids)).toBe(false);
      expect(edit.splitDrawing(p, c.id, ids)).toBe(p);
    }
    expect(edit.canSplit(only(p), set("a"))).toBe(true);
  });

  it("joins whole drawings under the earliest id, with all notes and the latest slide", () => {
    const q = edit.joinDrawings(p, c.id, set("z", "b"));
    expect(drawings(q)).toEqual(["a", "a", "a", "m"]);
    expect(only(q).notes.map((n) => n.drawing)).toEqual(["a", "a", null]);
    expect(only(q).slides).toEqual([{ id: "a", distance: 9, author: "", time: at(2) }]);
  });
  it("goes by when a drawing was drawn, not by its place in the list", () => {
    const q = edit.setCanvas(p, c.id, (x) => ({ ...x, strokes: x.strokes.toReversed() }));
    expect(new Set(drawings(edit.joinDrawings(q, c.id, set("z", "a"))))).toEqual(set("a", "m"));
  });
  it("never joins across layers, nor one drawing alone", () => {
    for (const ids of [set(), set("a"), set("a", "b"), set("a", "m"), set("a", "z", "m")]) {
      expect(edit.canJoin(only(p), ids)).toBe(false);
      expect(edit.joinDrawings(p, c.id, ids)).toBe(p);
    }
    expect(edit.canJoin(only(p), set("a", "z"))).toBe(true);
  });
  it("undoes each in one step", () => {
    for (const change of [edit.splitDrawing, edit.joinDrawings]) {
      const store = new Store(p);
      store.apply((q) => change(q, c.id, change === edit.splitDrawing ? set("b") : set("a", "z")), c.id);
      expect(store.project).not.toBe(p);
      store.undo();
      expect(store.project).toEqual(p);
      expect(store.canUndo).toBe(false);
    }
  });
});
