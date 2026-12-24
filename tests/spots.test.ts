import { describe, expect, it } from "vitest";
import * as edit from "../src/core/edit.ts";
import { newCanvas, newProject, type Project, type Vec2 } from "../src/core/model.ts";
import { noteSpots, stackNotes, type Stacked } from "../src/core/notes.ts";
import type { Place } from "../src/core/place/index.ts";
import { note, persp, stroke } from "./helpers.ts";

const base = newProject();
const layer = base.layers[0].id;
const line = stroke(layer, [[100, 100], [200, 100], [300, 100]], { id: "a" });
const view = (more = {}) => newCanvas(base, "View", [1000, 600], persp, { id: "v", strokes: [line], ...more });
const place: Place = {
  drawing: "a",
  canvas: "v",
  how: "edges",
  support: 1,
  strokes: [{ id: "a", points: [[1, 0, 0], [2, 0, 0], [3, 0, 0]] }],
  lines: [],
  plane: null,
  box: { min: [1, 0, 0], max: [3, 0, 0] },
};
const placed = new Map([["a", place]]);
const none = new Map<string, Place>();
// The middle of the canvas, so its sight line is the view axis.
const middle: Vec2 = [500, 300];
const ahead = (d: number) => {
  const v = persp.target.map((t, i) => t - persp.position[i]);
  return persp.position.map((p, i) => p + (v[i] / Math.hypot(...v)) * d);
};
const spots = (p: Project, places = placed, surface: number | null = 5) =>
  noteSpots(p, places, () => surface, () => 2);
const project = (...notes: ReturnType<typeof note>[]): Project => ({ ...base, canvases: [view({ notes })] });

describe("where a note goes", () => {
  it("is beside its placed drawing, at the ink nearest its pin", () => {
    const [spot] = spots(project(note(layer, { drawing: "a", at: [215, 140] })));
    expect(spot).toMatchObject({ canvas: "v", on: "drawing", at: [2, 0, 0] });
  });

  it("is on the surface under its pin when it is about the view, or about ink that isn't placed", () => {
    for (const [drawing, places] of [[null, placed], ["a", none], ["gone", placed]] as const) {
      const [spot] = spots(project(note(layer, { drawing, at: middle })), places);
      expect(spot.on).toBe("surface");
      spot.at.forEach((v, i) => expect(v).toBeCloseTo(ahead(5)[i]));
    }
  });

  it("stays on its film where there is no surface, and on a sheet", () => {
    const pinned = note(layer, { at: middle });
    for (const spot of [
      spots(project(pinned), none, null)[0],
      spots({ ...base, canvases: [view({ base: "sheet", notes: [pinned] })] })[0],
    ]) {
      expect(spot.on).toBe("film");
      spot.at.forEach((v, i) => expect(v).toBeCloseTo(ahead(2)[i]));
    }
  });

  it("leaves out notes on hidden layers", () => {
    const p = project(note(layer), note(layer));
    expect(spots(p)).toHaveLength(2);
    expect(spots(edit.showLayer(p, layer, false))).toEqual([]);
  });
});

describe("stacking notes", () => {
  /** Words above and to the right of a pin, or below it. */
  const at = (x: number, y: number, down = false): Stacked => ({
    at: [x, y],
    box: down ? [x + 5, y + 5, x + 85, y + 25] : [x + 5, y - 25, x + 85, y - 5],
  });
  const moved = (s: Stacked, dy: number) => [s.box[0], s.box[1] + dy, s.box[2], s.box[3] + dy];
  const apart = (items: Stacked[]) => {
    const boxes = stackNotes(items, 3).map((dy, i) => moved(items[i], dy));
    boxes.forEach((a, i) => {
      for (const b of boxes.slice(i + 1)) {
        expect(a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]).toBe(false);
      }
      for (const { at: [x, y] } of items) expect(x > a[0] && x < a[2] && y > a[1] && y < a[3]).toBe(false);
    });
    return boxes;
  };

  it("leaves notes that are clear of each other", () => {
    expect(stackNotes([at(0, 100), at(200, 100), at(0, 300)], 3)).toEqual([0, 0, 0]);
  });

  it("stacks those that would overlap, the lowest staying put", () => {
    const items = [at(100, 100), at(100, 100), at(120, 110)];
    apart(items);
    expect(stackNotes(items, 3)[2]).toBe(0);
  });

  it("stacks downward words that hang below their pin", () => {
    const items = [at(100, 10, true), at(100, 10, true)];
    const [a, b] = apart(items);
    expect(Math.min(a[1], b[1])).toBe(15);
    expect(Math.max(a[1], b[1])).toBeGreaterThan(35);
  });

  it("keeps words off other pins", () => {
    apart([at(100, 100), at(120, 85)]);
  });
});
