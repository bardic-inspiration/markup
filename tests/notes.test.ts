import { describe, expect, it } from "vitest";
import * as edit from "../src/core/edit.ts";
import { newCanvas, newProject, type Stroke, type Vec2 } from "../src/core/model.ts";
import { about, noteHit, noteLayout, noteLines } from "../src/core/notes.ts";
import { Store } from "../src/core/store.ts";
import { note, persp, stroke } from "./helpers.ts";

const line = (id: string, layer: string, from: Vec2, to: Vec2, more: Partial<Stroke> = {}) =>
  stroke(layer, [from, to], { id, ...more });

describe("note lines", () => {
  const long = "a".repeat(40);

  it("breaks at 32 characters between words", () => {
    const words = "Volume, roof and plinth; the reading room is pushed out";
    expect(noteLines(words)).toEqual(["Volume, roof and plinth; the", "reading room is pushed out"]);
    expect(noteLines(`${"a".repeat(30)} b`)).toEqual([`${"a".repeat(30)} b`]);
    expect(noteLines(`${"a".repeat(31)} b`)).toEqual(["a".repeat(31), "b"]);
  });
  it("keeps typed line breaks, empty lines too", () => {
    expect(noteLines("Roof\n\nPlinth")).toEqual(["Roof", "", "Plinth"]);
    expect(noteLines("Roof\r\nPlinth")).toEqual(["Roof", "Plinth"]);
  });
  it("breaks a longer word", () => {
    expect(noteLines(long)).toEqual(["a".repeat(32), "a".repeat(8)]);
    expect(noteLines(`see ${long}`)).toEqual(["see", "a".repeat(32), "a".repeat(8)]);
    expect(noteLines(`${long} end`)).toEqual(["a".repeat(32), `${"a".repeat(8)} end`]);
    // Counted by character, so one of two code units stays whole.
    expect(noteLines("🏠".repeat(33))).toEqual(["🏠".repeat(32), "🏠"]);
  });
});

describe("what a note is about", () => {
  const { project: p, layer: other } = edit.addLayer(newProject(), "topic");
  const layer = p.layers[0].id;
  const c = newCanvas(p, "View", [1000, 600], persp, {
    strokes: [line("a", layer, [100, 100], [100, 300]), line("b", other.id, [140, 100], [140, 300])],
  });

  it("is the nearest drawing within 2.5% of the canvas width, on that drawing's layer", () => {
    expect(about(p, c, [110, 200], other.id)).toEqual({ drawing: "a", layer });
    expect(about(p, c, [130, 200], layer)).toEqual({ drawing: "b", layer: other.id });
    expect(about(p, c, [75, 200], other.id)).toEqual({ drawing: "a", layer });
  });
  it("is the view, on the active layer, with none that near", () => {
    expect(about(p, c, [74.9, 200], other.id)).toEqual({ drawing: null, layer: other.id });
    expect(about(p, c, [500, 500], layer)).toEqual({ drawing: null, layer });
  });
  it("looks only at visible drawings", () => {
    const hidden = edit.showLayer(p, layer, false);
    expect(about(hidden, c, [105, 200], other.id)).toEqual({ drawing: null, layer: other.id });
  });
  it("reaches as far on a larger canvas, by its width", () => {
    const wide = { ...c, size: [2000, 600] as Vec2 };
    expect(about(p, wide, [50, 200], other.id).drawing).toBe("a");
  });
});

describe("where a note shows", () => {
  const size: Vec2 = [1000, 600];
  const put = (at: Vec2, text = "Roof and plinth") => noteLayout({ at, text, size: 20 }, size);

  it("is up and to the right of its pin", () => {
    const l = put([500, 300]);
    expect(l.anchor).toBe("start");
    expect(l.x).toBeGreaterThan(500);
    expect(l.box[3]).toBeLessThan(300);
  });
  it("takes the side with room near each edge", () => {
    for (const at of [[2, 2], [998, 2], [2, 598], [998, 598], [500, 0], [500, 600]] as Vec2[]) {
      const [x0, y0, x1, y1] = put(at, "one\ntwo\nthree").box;
      expect([x0, y0]).toEqual([expect.any(Number), expect.any(Number)]);
      expect(x0).toBeGreaterThanOrEqual(0);
      expect(y0).toBeGreaterThanOrEqual(0);
      expect(x1).toBeLessThanOrEqual(1000);
      expect(y1).toBeLessThanOrEqual(600);
    }
    expect(put([998, 300]).anchor).toBe("end");
    expect(put([500, 2]).box[1]).toBeGreaterThan(2);
  });
  it("is hit on its pin or its words", () => {
    const p = newProject();
    const n = note(p.layers[0].id, { at: [500, 300], size: 20 });
    const c = newCanvas(p, "View", size, persp, { notes: [n] });
    const [x0, y0, x1, y1] = noteLayout(n, size).box;
    expect(noteHit(p, c, [503, 303], 8)).toEqual({ note: n, part: "pin" });
    expect(noteHit(p, c, [(x0 + x1) / 2, (y0 + y1) / 2], 8)).toEqual({ note: n, part: "words" });
    expect(noteHit(p, c, [400, 400], 8)).toBeNull();
    expect(noteHit(edit.showLayer(p, p.layers[0].id, false), c, [500, 300], 8)).toBeNull();
  });
});

describe("making and changing notes", () => {
  const { project, layer: other } = edit.addLayer(newProject(), "topic");
  const layer = project.layers[0].id;
  const c = newCanvas(project, "View", [1000, 600], persp);
  const start = { ...project, canvases: [{ ...c, strokes: [line("a", other.id, [100, 100], [100, 300])] }] };
  const n = note(layer, { at: [500, 500] });
  const notes = (s: Store) => s.project.canvases[0].notes;

  it("is one undo step each to make, edit, move and delete", () => {
    const s = new Store(start);
    const step = (change: Parameters<Store["apply"]>[0]) => {
      const before = s.project;
      s.apply(change, c.id);
      const after = s.project;
      s.undo();
      expect(s.project.canvases).toEqual(before.canvases);
      s.redo();
      expect(s.project.canvases).toEqual(after.canvases);
    };
    step((p) => edit.addNote(p, c.id, n));
    step((p) => edit.setNote(p, c.id, n.id, "Plinth"));
    expect(notes(s)[0]).toMatchObject({ text: "Plinth", at: [500, 500] });
    step((p) => edit.moveNote(p, c.id, n.id, [105, 200], layer));
    expect(notes(s)[0]).toMatchObject({ at: [105, 200], drawing: "a", layer: other.id });
    step((p) => edit.removeNote(p, c.id, n.id));
    expect(notes(s)).toEqual([]);
  });
  it("is tied by a move to what it lands beside, or to the view", () => {
    const tied = edit.addNote(start, c.id, { ...n, drawing: "a", layer: other.id, at: [105, 200] });
    const moved = edit.moveNote(tied, c.id, n.id, [600.004, 200], layer);
    expect(moved.canvases[0].notes[0]).toMatchObject({ at: [600, 200], drawing: null, layer });
  });
  it("keeps no empty note", () => {
    expect(edit.addNote(start, c.id, { ...n, text: " \n " })).toBe(start);
    const made = edit.addNote(start, c.id, n);
    expect(edit.setNote(made, c.id, n.id, "  ").canvases[0].notes).toEqual([]);
  });
  it("changes nothing when the words are the same", () => {
    const made = edit.addNote(start, c.id, n);
    expect(edit.setNote(made, c.id, n.id, `${n.text}\n`)).toBe(made);
    expect(edit.setNote(made, c.id, "gone", "x")).toBe(made);
  });
});
