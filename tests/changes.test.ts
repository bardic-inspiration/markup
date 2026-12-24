/** Changes to saved strokes and notes, and what is left of them when copies are merged. */

import { afterEach, describe, expect, it, vi } from "vitest";
import { pieceShift, stamp } from "../src/core/changes.ts";
import * as edit from "../src/core/edit.ts";
import { type Bundle, projectFiles, readProject } from "../src/core/format.ts";
import { merge as mergeBundles } from "../src/core/merge.ts";
import { type Canvas, newCanvas, newLayer, newProject, type Project, type Slide } from "../src/core/model.ts";
import { Store } from "../src/core/store.ts";
import { note, persp, stroke, wave as rough } from "./helpers.ts";

/** On hundredths of a pixel, where moving puts ink, so that moving it back gives the same. */
const wave = (x: number, y: number) => rough(x, y).map((p) => p.map((v) => Math.round(v * 100) / 100));

const bundle = (project: Project): Bundle => ({ project, assets: new Map() });
const merge = (a: Project, b: Project) => mergeBundles(bundle(a), bundle(b)).bundle.project;
const day = (n: number) => `2027-01-${String(n).padStart(2, "0")}T00:00:00.000Z`;
/** A copy with changes made since `known`, saved on a day. */
const saved = (p: Project, known: Project, n: number): Project => ({ ...stamp(p, known, day(n)), modified: day(n) });

/** One view with a drawing of two strokes and a note, and another drawing. */
const V = "view-1";
const layers = [0, 1, 2].map((n) => ({ ...newLayer(`Topic ${n}`), id: `l${n}` }));
const start = newProject();
const base: Project = {
  ...edit.addCanvas(start, {
    ...newCanvas(start, "View", [1440, 900], persp, { id: V }),
    strokes: [
      stroke("l0", wave(0, 0), { id: "a1", drawing: "a1" }),
      stroke("l0", wave(0, 30), { id: "a2", drawing: "a1" }),
      stroke("l0", wave(700, 0), { id: "b1", drawing: "b1" }),
    ],
    notes: [note("l0", { id: "n", drawing: "a1" })],
  }),
  layers,
  modified: day(1),
};
const view = (p: Project) => p.canvases.find((c) => c.id === V)!;
const line = (p: Project, id: string) => view(p).strokes.find((s) => s.id === id)!;
const recaption = (p: Project, caption = "Later") => edit.setCanvas(p, V, { caption });
const nudge = (p: Project, id: string, dx: number) => edit.moveStrokes(p, V, new Set([id]), dx, 0);

/** Everything on the view, in an order that doesn't depend on which side was ours. */
const ink = (p: Project) => {
  const sorted = <T extends { id: string }>(list: T[]) => [...list].sort((a, b) => (a.id < b.id ? -1 : 1));
  return { strokes: sorted(view(p).strokes), notes: sorted(view(p).notes) };
};

describe("stamping", () => {
  it("marks what differs from the last known version, and nothing else", () => {
    const p = edit.addStroke(nudge(base, "a1", 5), V, stroke("l0", wave(0, 500), { id: "new" }));
    const out = stamp(p, base, day(2));
    expect(view(out).strokes.map((s) => s.changed)).toEqual([{ place: day(2) }, undefined, undefined, undefined]);
    // Saved again without a change to it, the time stays.
    expect(line(stamp(recaption(p), out, day(3)), "a1").changed).toEqual({ place: day(2) });
    expect(line(stamp(nudge(out, "b1", 1), out, day(3)), "a1").changed).toEqual({ place: day(2) });
  });
  it("leaves the project alone when nothing changed", () => {
    expect(stamp(base, base, day(2)).canvases).toBe(base.canvases);
    // As after undoing a change that never went out.
    const same = nudge(nudge(base, "a1", 5), "a1", -5);
    expect(ink(stamp(same, base, day(2)))).toEqual(ink(base));
  });
  it("is later than what it replaces, on a clock that runs behind", () => {
    const ahead = saved(nudge(base, "a1", 5), base, 9);
    const back = stamp(nudge(ahead, "a1", 5), ahead, day(3));
    expect(line(back, "a1").changed).toEqual({ place: "2027-01-09T00:00:00.001Z" });
    expect(line(merge(ahead, { ...back, modified: day(3) }), "a1").points[0]).toBe(10);
  });
  it("keeps a time for each part of a note", () => {
    const words = saved(edit.setNote(base, V, "n", "Wall"), base, 2);
    const moved = saved(nudge(nudge(words, "a1", 5), "a2", 5), words, 3);
    expect(view(moved).notes[0].changed).toEqual({ words: day(2) });
    const both = saved(edit.moveStrokes(words, V, new Set(["a1", "a2"]), 5, 0), words, 3);
    expect(view(both).notes[0].changed).toEqual({ words: day(2), place: day(3) });
  });
  it("marks what became of a line that is rubbed out in the same session", () => {
    const rub = (p: Project, id = "a1") => edit.erase(p, V, [line(p, id).points[60], line(p, id).points[61]], 3, false);
    const pieces = (p: Project) => view(stamp(p, base, day(2))).strokes.filter((s) => !line(base, s.id)).map((s) => s.changed);
    expect(pieces(rub(base))).toEqual([undefined, undefined]);
    expect(pieces(rub(nudge(base, "a1", 5)))).toEqual([{ place: day(2) }, { place: day(2) }]);
    expect(pieces(rub(edit.splitDrawing(base, V, new Set(["a1"]))))).toEqual([{ group: day(2) }, { group: day(2) }]);
    // An older copy doesn't undo the split.
    const split = saved(rub(edit.splitDrawing(base, V, new Set(["a1"]))), base, 2);
    expect(ink(merge(split, { ...recaption(base), modified: day(9) }))).toEqual(ink(split));
  });
  it("knows the pieces of a ruled line after going over it again and again", () => {
    const ruled = edit.addStroke(base, V, stroke("l0", [], { id: "r", straight: true, points: [100, 600, 0.5, 0, 900, 660, 0.5, 437] }));
    let rubbed = ruled;
    for (let x = 300; x < 600; x += 3.7) rubbed = edit.erase(rubbed, V, [x, 600 + ((x - 100) * 60) / 800], 11, false);
    const pieces = view(rubbed).strokes.slice(3);
    expect(pieces).toHaveLength(2);
    for (const s of pieces) {
      expect(pieceShift(s, line(ruled, "r"))).toEqual([0, 0]);
      const by = pieceShift(s, line(nudge(ruled, "r", 40), "r"))!;
      expect(Math.hypot(by[0] - 40, by[1])).toBeLessThan(2);
      expect(pieceShift(s, line(ruled, "a1"))).toBeNull();
    }
  });
  it("brings back what was deleted under a new id, the same each time", () => {
    const without = saved(edit.removeNote(edit.removeStrokes(base, V, new Set(["a1"])), V, "n"), base, 2);
    const back = saved(base, without, 3);
    expect(view(back).strokes.map((s) => s.id)).toEqual(["a1-2", "a2", "b1"]);
    expect(view(back).notes.map((n) => n.id)).toEqual(["n-2"]);
    expect(back.removed).toEqual(["a1", "n"]);
    // It counts as changed, so that a copy with the old one doesn't decide where it is.
    expect(line(back, "a1-2").changed).toEqual({ place: day(3), group: day(3) });
    // An older state of the project is still the same ink.
    expect(stamp(base, back, day(4)).canvases).toEqual(back.canvases);
    const again = saved(edit.removeStrokes(back, V, new Set(["a1-2"])), back, 5);
    expect(view(stamp(base, again, day(6))).strokes[0].id).toBe("a1-3");
  });
  it("marks pieces of a drawing that changed layers", () => {
    const moved = edit.relayerStrokes(base, V, new Set(["a1", "a2"]), "l1");
    const rubbed = edit.erase(moved, V, [line(base, "a1").points[60], line(base, "a1").points[61]], 3, false);
    const pieces = view(stamp(rubbed, base, day(2))).strokes.filter((s) => s.drawing === "a1");
    expect(pieces).toHaveLength(3);
    expect(pieces.every((s) => s.changed?.group === day(2))).toBe(true);
  });
  it("is in the files, and a project without it opens as it is", async () => {
    for (const p of [base, saved(edit.setNote(nudge(base, "a1", 5), V, "n", "Wall"), base, 2)]) {
      const files = projectFiles(p);
      expect((await readProject(async (path) => files.get(path)!)).project).toEqual(p);
    }
  });
});

describe("the open project", () => {
  const sent = (s: Store, n: number) => {
    const [from, out] = [s.project, { ...s.stamped(day(n)), modified: day(n) }];
    s.wentOut(out, from);
    return out;
  };

  it("keeps a stroke deleted that was drawn, sent and then deleted", () => {
    const store = new Store(base);
    store.apply((p) => edit.addStroke(p, V, stroke("l0", wave(0, 500), { id: "new" })));
    const reply = saved(recaption(sent(store, 2)), base, 3);
    store.apply((p) => edit.removeStrokes(p, V, new Set(["new"])));
    store.merged(merge(store.stamped(day(4)), reply), V);
    expect(view(store.project).strokes.map((s) => s.id)).toEqual(["a1", "a2", "b1"]);
  });
  it("still knows of a deletion once it was sent, and after undoing past a save", () => {
    const store = new Store(base);
    store.apply((p) => edit.removeStrokes(p, V, new Set(["b1"])));
    store.apply(recaption);
    sent(store, 2);
    expect(store.stamped().removed).toEqual(["b1"]);
    store.undo();
    expect(store.stamped().removed).toEqual(["b1"]);
  });
  it("counts undoing a change that was sent as a change", () => {
    const store = new Store(base);
    store.apply((p) => nudge(p, "a1", 5));
    const reply = { ...recaption(sent(store, 2)), modified: day(3) };
    store.undo();
    const now = store.stamped(day(4));
    expect(line(now, "a1").changed).toEqual({ place: day(4) });
    for (const m of [merge(now, reply), merge(reply, now)]) expect(line(m, "a1").points[0]).toBe(0);
  });
  it("keeps ink and notes that were deleted, sent and brought back, with undo and redo around it", () => {
    const store = new Store(base);
    store.apply((p) => edit.removeNote(edit.removeStrokes(p, V, new Set(["a1"])), V, "n"));
    const copy = sent(store, 2);
    const reply = saved(edit.addStroke(copy, V, stroke("l0", wave(0, 500), { id: "theirs" })), copy, 3);
    store.undo();
    const ids = () => [...view(store.project).strokes, ...view(store.project).notes].map((t) => t.id);
    const take = () => store.merged(merge(store.stamped(day(4)), reply), V);
    take();
    expect(ids()).toEqual(["a1-2", "a2", "b1", "theirs", "n-2"]);
    expect(line(store.project, "a1-2").points).toEqual(line(base, "a1").points);
    store.undo();
    take();
    expect(ids()).toEqual(["a1-2", "a2", "b1", "theirs", "n-2"]);
    store.undo();
    store.redo();
    expect(ids()).toEqual(["a1-2", "a2", "b1", "theirs", "n-2"]);
    // Deleted again by redo, it is gone; back again, it stays.
    store.undo();
    sent(store, 5);
    store.redo();
    store.undo();
    expect(view(store.stamped(day(6))).strokes.map((s) => s.id)).toEqual(["a1-2", "a2", "b1"]);
  });
  it("stamps unsaved edits before it takes in a copy", () => {
    const store = new Store(base);
    store.apply((p) => nudge(p, "a1", 5));
    store.merged(merge(store.stamped(day(2)), saved(nudge(base, "b1", 5), base, 3)), V);
    expect(line(store.project, "a1").points[0]).toBe(5);
    // What the copy changed isn't changed here.
    const next = store.stamped(day(9));
    expect(["a1", "b1"].map((id) => line(next, id).changed?.place)).toEqual([day(2), day(3)]);
  });
  it("lets a merge be undone and done again, and undone after a save it deletes", () => {
    const store = new Store(base);
    const reply = saved(edit.addStroke(base, V, stroke("l0", wave(0, 500), { id: "theirs" })), base, 2);
    const take = () => store.merged(merge(store.stamped(day(3)), reply), V);
    take();
    store.undo();
    expect(store.stamped().removed).toEqual([]);
    take();
    expect(line(store.project, "theirs")).toBeDefined();
    store.undo();
    store.redo();
    store.apply((p) => edit.removeStrokes(p, V, new Set(["theirs"])));
    expect(store.stamped().removed).toEqual(["theirs"]);
    store.undo();
    sent(store, 4);
    store.undo();
    expect(store.stamped().removed).toEqual(["theirs"]);
  });
  it("is the same project after sending it unchanged, and keeps its history", () => {
    const store = new Store(base);
    sent(store, 2);
    expect(store.project).toBe(base);
    store.apply((p) => nudge(p, "a1", 5));
    const edited = store.project;
    sent(store, 3);
    expect(store.project).not.toBe(base);
    expect(line(store.project, "a1").points).toBe(line(edited, "a1").points);
    store.undo();
    expect(ink(store.project)).toEqual(ink(base));
    expect(store.canUndo).toBe(false);
  });
});

describe("merging changes", () => {
  const all = new Set(["a1", "a2"]);
  const changes: [string, (p: Project) => Project, (c: Canvas) => unknown, unknown][] = [
    ["a move", (p) => nudge(p, "a1", 5), (c) => c.strokes[0].points[0], 5],
    ["a split", (p) => edit.splitDrawing(p, V, new Set(["a2"])), (c) => c.strokes[1].drawing === "a1", false],
    ["a join", (p) => edit.joinDrawings(p, V, new Set(["a1", "b1"])), (c) => c.strokes[2].drawing, "a1"],
    ["a change of layer", (p) => edit.relayerStrokes(p, V, all, "l1"), (c) => [...c.strokes.slice(0, 2), c.notes[0]].map((t) => t.layer), ["l1", "l1", "l1"]],
    ["a note's words", (p) => edit.setNote(p, V, "n", "Wall"), (c) => c.notes[0].text, "Wall"],
  ];
  it.each(changes)("keeps %s from the copy saved earlier", (_, change, read, expected) => {
    const [early, late] = [saved(change(base), base, 2), saved(recaption(base), base, 3)];
    expect(read(view(base))).not.toEqual(expected);
    for (const m of [merge(early, late), merge(late, early)]) {
      expect(read(view(m))).toEqual(expected);
      expect(view(m).caption).toBe("Later");
      expect(ink(m)).toEqual(ink(early));
    }
  });

  it("takes the later of two changes to a stroke, whichever copy was saved later", () => {
    const first = saved(nudge(base, "a1", 5), base, 2);
    const second = saved(nudge(base, "a1", 7), base, 3);
    const resaved = saved(recaption(first), first, 4);
    for (const m of [merge(first, second), merge(second, first), merge(resaved, second), merge(second, resaved)])
      expect(line(m, "a1").points[0]).toBe(7);
  });
  const both = (x: Project, y: Project) => [merge(x, y), merge(y, x)];
  const follows: [string, (p: Project) => Project, (p: Project) => unknown, unknown][] = [
    ["moves its drawing", (p) => edit.moveStrokes(p, V, all, 5, 0), (p) => view(p).notes[0].at, [55, 50]],
    ["changes its layer", (p) => edit.relayerStrokes(p, V, all, "l1"), (p) => view(p).notes[0].layer, "l1"],
    ["joins it to another", (p) => edit.joinDrawings(edit.addStroke(p, V, stroke("l0", wave(0, 500), { id: "z", time: "2026-01-01T00:00:00.000Z" })), V, new Set(["a1", "z"])), (p) => view(p).notes[0].drawing, "z"],
  ];
  it.each(follows)("keeps a note's new words when the other copy %s, before or after", (_, change, read, expected) => {
    for (const [n, m] of [[2, 3], [3, 2]]) {
      for (const p of both(saved(edit.setNote(base, V, "n", "Wall"), base, n), saved(change(base), base, m))) {
        expect(view(p).notes[0].text).toBe("Wall");
        expect(read(p)).toEqual(expected);
      }
    }
  });
  it("keeps a move when the other copy regroups the ink, and the other way round", () => {
    const moved = edit.moveStrokes(base, V, all, 5, 0);
    for (const regroup of [
      (p: Project) => edit.joinDrawings(p, V, new Set(["a1", "b1"])),
      (p: Project) => edit.relayerStrokes(p, V, all, "l1"),
    ]) {
      for (const [n, m] of [[2, 3], [3, 2]]) {
        const [p, q] = both(saved(moved, base, n), saved(regroup(base), base, m));
        const { strokes, notes } = view(regroup(moved));
        const plain = (c: { strokes: object[]; notes: object[] }) => [...c.strokes, ...c.notes].map((t) => ({ ...t, changed: undefined }));
        for (const r of [p, q]) expect(plain(view(r))).toEqual(plain({ strokes, notes }));
      }
    }
    // Only one line nudged in the other copy.
    for (const p of both(saved(edit.relayerStrokes(base, V, all, "l1"), base, 2), saved(nudge(base, "a1", 1), base, 3))) {
      expect(view(p).strokes.map((s) => [s.layer, s.points[0]])).toEqual([["l1", 1], ["l1", 0], ["l0", 700]]);
    }
  });
  describe("takes what is left of a rubbed out line along when the other copy", () => {
    const [x, y] = line(base, "a1").points.slice(60);
    const rubbed = edit.erase(base, V, [x, y], 3, false);
    const pieces = (p: Project) => view(p).strokes.filter((s) => s.author === "" && !["a1", "a2", "b1", "z"].includes(s.id));
    const starts = pieces(rubbed).map((s) => s.points[0]);
    const cases: [string, (p: Project) => Project, (p: Project) => void][] = [
      ["moves its drawing", (p) => edit.moveStrokes(p, V, all, 5, 7), (p) => {
        expect(pieces(p).map((s) => s.points[0])).toEqual(starts.map((v) => Math.round((v + 5) * 100) / 100));
        expect(line(p, "a2").points[0]).toBe(5);
      }],
      ["moves that line alone", (p) => nudge(p, "a1", 5), (p) => {
        expect(pieces(p).map((s) => s.points[0])).toEqual(starts.map((v) => Math.round((v + 5) * 100) / 100));
      }],
      ["splits it off", (p) => edit.setCanvas(edit.splitDrawing(p, V, new Set(["a1"])), V, (c) => ({ ...c, notes: [note("l0", { id: "m", drawing: c.strokes[0].drawing })] })), (p) => {
        expect(pieces(p).map((s) => s.drawing)).toEqual(Array(2).fill(view(p).notes.find((n) => n.id === "m")!.drawing));
        expect(line(p, "a2").drawing).toBe("a1");
      }],
      ["joins its drawing", (p) => edit.joinDrawings(p, V, new Set(["a1", "b1"])), (p) => {
        expect(new Set(view(p).strokes.map((s) => s.drawing))).toEqual(new Set(["a1"]));
      }],
      ["joins it into another", follows[2][1], (p) => {
        expect(pieces(p).map((s) => s.drawing)).toEqual(["z", "z"]);
        expect(view(p).notes[0].drawing).toBe("z");
      }],
    ];
    it.each(cases)("%s, whichever came first", (_, change, check) => {
      for (const [n, m] of [[2, 3], [3, 2]]) {
        const [mine, theirs] = [saved(change(base), base, n), saved(rubbed, base, m)];
        for (const p of both(mine, theirs)) {
          expect(pieces(p)).toHaveLength(2);
          check(p);
          expect(ink(merge(p, mine))).toEqual(ink(p));
          expect(ink(merge(p, theirs))).toEqual(ink(p));
        }
      }
    });
  });
  it("keeps a distance set in the session that moved the drawing, when the other copy splits a line off", () => {
    const far = edit.setSlide(edit.moveStrokes(base, V, all, 5, 0), V, { id: "a1", distance: 9, author: "", time: day(2) });
    for (const p of both(saved(far, base, 3), saved(edit.splitDrawing(base, V, new Set(["a2"])), base, 4))) {
      expect(view(p).slides.map((s) => [s.id, s.distance])).toEqual([["a1", 9]]);
    }
  });
  it("takes the copy saved later when neither says when it was changed", () => {
    const [x, y] = [{ ...nudge(base, "a1", 5), modified: day(2) }, { ...nudge(base, "a1", 7), modified: day(3) }];
    for (const m of [merge(x, y), merge(y, x)]) expect(line(m, "a1").points[0]).toBe(7);
  });
  it("puts a drawing on the layer it was last moved to, also what was drawn or rubbed out in the other copy", () => {
    const moved = saved(edit.relayerStrokes(base, V, all, "l1"), base, 2);
    const drawn = edit.setCanvas(base, V, (c) => ({ ...c, strokes: [...c.strokes, stroke("l0", wave(0, 60), { id: "a3", drawing: "a1" })] }));
    const [x, y] = line(base, "a1").points.slice(60);
    const theirs = saved(edit.erase(drawn, V, [x, y], 3, false), base, 3);
    for (const m of [merge(moved, theirs), merge(theirs, moved)]) {
      expect(view(m).strokes.filter((s) => s.drawing === "a1").map((s) => s.layer)).toEqual(["l1", "l1", "l1", "l1"]);
      expect(view(m).notes[0].layer).toBe("l1");
      // An old copy doesn't take it back.
      expect(ink(merge(m, { ...base, modified: day(9) }))).toEqual(ink(m));
    }
  });
  it("keeps ink that was moved to a layer the other copy deleted", () => {
    const moved = saved(edit.relayerStrokes(base, V, all, "l1"), base, 2);
    const without = saved(edit.removeLayer(base, "l1"), base, 3);
    for (const m of [merge(moved, without), merge(without, moved)]) {
      expect(view(m).strokes.map((s) => [s.id, s.layer])).toEqual([["a1", "l0"], ["a2", "l0"], ["b1", "l0"]]);
      expect(view(m).notes[0].layer).toBe("l0");
    }
  });
  it("gives the same from three copies in any order, and from one merged twice", () => {
    const copies = [
      saved(edit.relayerStrokes(nudge(base, "b1", 3), V, all, "l1"), base, 2),
      saved(edit.setNote(nudge(base, "b1", 4), V, "n", "Wall"), base, 3),
      saved(edit.joinDrawings(recaption(base), V, new Set(["a1", "b1"])), base, 4),
    ];
    const orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
    const [one, ...more] = orders.map((o) => o.map((i) => copies[i]).reduce(merge));
    for (const m of more) expect(ink(m)).toEqual(ink(one));
    expect(line(one, "b1").drawing).toBe("a1");
    for (const c of copies) expect(merge(one, c)).toEqual(one);
  });
});

/** A small generator, so that a failure comes back with its seed. */
function random(seed: number) {
  let a = seed;
  return (n: number) => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
}

/**
 * A copy under random edits. For each distance it remembers which strokes it was given to: those of the
 * drawing at the time, and after a split those that kept it.
 */
class Copy {
  known: Project;
  given = new Map<string, Set<string>>();
  private givenAtSave = new Map<string, Set<string>>();
  constructor(public p: Project, private pick: (n: number) => number, private tick: () => string, private deletes: boolean, from?: Copy) {
    this.known = p;
    if (from) [this.given, this.givenAtSave] = [new Map(from.given), new Map(from.given)];
  }
  /** Whether a stroke is another one, or a piece of it. */
  static from = (id: string, of: string) => id === of || id.startsWith(`${of}--`);
  static of = (c: Canvas, drawing: string) => c.strokes.filter((s) => s.drawing === drawing);
  static key = (s: Slide) => `${s.distance}`;

  edit(): void {
    const { pick } = this;
    const one = <T>(list: T[]) => list[pick(list.length)];
    const c = view(this.p);
    const n = this.tick();
    if (!c.strokes.length) return;
    const s = one(c.strokes);
    const some = new Set(c.strokes.filter((x) => (pick(2) ? x.drawing === s.drawing : !pick(5))).map((x) => x.id).concat(s.id));
    const whole = new Set(Copy.of(c, s.drawing).map((x) => x.id));
    const edits: (() => Project)[] = [
      () => edit.moveStrokes(this.p, V, pick(2) ? whole : some, 1 + pick(9), 0),
      () => edit.relayerStrokes(this.p, V, pick(2) ? whole : some, one(this.p.layers).id),
      () => edit.splitDrawing(this.p, V, new Set([s.id])),
      () => edit.joinDrawings(this.p, V, new Set([s.id, one(c.strokes).id])),
      () => edit.joinDrawings(this.p, V, new Set([s.id, one(c.strokes).id])),
      () => edit.setSlide(this.p, V, { id: s.drawing, distance: Date.parse(n), author: "", time: n }),
      () => edit.setSlide(this.p, V, { id: s.drawing, distance: Date.parse(n), author: "", time: n }),
      () => edit.setCanvas(this.p, V, { strokes: [...c.strokes, { ...stroke(s.layer, wave(0, 0)), id: `s${Date.parse(n)}`, drawing: s.drawing, time: n }] }),
      () => (c.notes.length ? edit.setNote(this.p, V, one(c.notes).id, n) : this.p),
    ];
    const deletions = [
      () => edit.removeStrokes(this.p, V, new Set([s.id])),
      () => this.rubOut(s.id, n),
      () => (pick(4) ? this.p : edit.removeLayer(this.p, one(this.p.layers).id)),
    ];
    if (this.deletes) edits.push(...deletions);
    this.p = one(edits)();
    this.settle(n);
  }
  private rubOut(id: string, n: string): Project {
    return edit.setCanvas(this.p, V, (c) => ({
      ...c,
      strokes: c.strokes.flatMap((s) => {
        const half = Math.floor(s.points.length / 8) * 4;
        if (s.id !== id || !half) return [s];
        const t0 = s.points[half + 3];
        const rest = s.points.slice(half).map((v, i) => (i % 4 === 3 ? v - t0 : v));
        return [
          { ...s, id: `${id}--${Date.parse(n)}0`, points: s.points.slice(0, half) },
          { ...s, id: `${id}--${Date.parse(n)}1`, points: rest, time: new Date(Date.parse(s.time) + t0).toISOString() },
        ];
      }),
    }));
  }
  /** A split leaves the distance with what stays, and new ink in the drawing has it too. */
  private settle(n: string): void {
    const c = view(this.p);
    for (const slide of c.slides) {
      const here = Copy.of(c, slide.id).map((s) => s.id);
      if (!here.length) continue;
      const to = [...(this.given.get(Copy.key(slide)) ?? [])];
      const kept = here.filter((id) => to.some((of) => Copy.from(id, of)) || id === `s${Date.parse(n)}`);
      this.given.set(Copy.key(slide), new Set(kept.length ? kept : here));
    }
  }
  /** Taking a drawing apart and putting it together again between two saves leaves no trace in the file. */
  private forget(): void {
    const c = view(this.p);
    for (const slide of c.slides) {
      const key = Copy.key(slide);
      const here = Copy.of(c, slide.id).map((s) => s.id);
      const before = this.givenAtSave.get(key);
      const back = before
        ? here.filter((id) => before.has(id))
        : here.every((id) => line(this.known, id)?.drawing === slide.id) ? here : [];
      this.given.set(key, new Set([...(this.given.get(key) ?? []), ...back]));
    }
    this.givenAtSave = new Map(this.given);
  }
  save(): Project {
    this.forget();
    const at = this.tick();
    this.p = { ...stamp(this.p, this.known, at), modified: at };
    this.known = this.p;
    return this.p;
  }
}

/** Two or three copies of a project that had some edits before, each edited and saved a few times. */
function copies(seed: number, count: number, deletes = true): Copy[] {
  seedIds(seed);
  const pick = random(seed);
  let clock = Date.parse(day(2));
  // Each machine's clock is off by its own amount.
  const clockOf = (off: number) => () => new Date((clock += 1000 + pick(5000) * 2) + off).toISOString();
  const work = (c: Copy) => {
    for (let i = 1 + pick(3); i; i--) {
      for (let k = pick(4); k; k--) c.edit();
      c.save();
    }
    return c;
  };
  const first = work(new Copy(base, pick, clockOf(0), deletes));
  return Array.from({ length: count }, (_, i) => work(new Copy(first.p, pick, clockOf(pick(3) ? 0 : (i + 1) * 60_001), deletes, first)));
}

/** Makes new ids come from the seed too. */
const seedIds = (seed: number) => {
  const pick = random(-seed);
  vi.spyOn(crypto, "getRandomValues").mockImplementation((bytes) => (bytes as Uint8Array).map(() => pick(256)) as never);
};
afterEach(() => vi.restoreAllMocks());

const seeds = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

describe("random edits to copies", () => {
  // In four parts, so that each stays well within the time a test has on a slow machine.
  it.each([0, 1000, 2000, 3000])("merge the same both ways, on one layer per drawing, with no distance on ink it wasn't given to (seeds after %i)", (after) => {
    for (const seed of seeds(1000).map((n) => n + after)) {
      const [x, y] = copies(seed, 2);
      const m = merge(x.p, y.p);
      const other = merge(y.p, x.p);
      const say = `seed ${seed}`;
      const slides = (p: Project) => Object.fromEntries(view(p).slides.map((s) => [s.id, s.distance]));
      expect(ink(other), say).toEqual(ink(m));
      expect(slides(other), say).toEqual(slides(m));
      expect(merge(m, y.p), say).toEqual(m);
      expect(ink(merge(m, x.p)), say).toEqual(ink(m));

      const c = view(m);
      const layerOf = new Map(c.strokes.map((s) => [s.drawing, s.layer]));
      for (const t of [...c.strokes, ...c.notes]) expect(t.layer, say).toBe(layerOf.get(t.drawing!) ?? t.layer);

      // Ink that both have, on layers both have, is there unless someone deleted it.
      const gone = new Set(m.removed);
      const has = new Set(c.strokes.map((s) => s.id));
      for (const s of view(x.p).strokes) {
        const t = line(y.p, s.id);
        if (t && ![s.id, s.layer, t.layer].some((id) => gone.has(id))) expect(has.has(s.id), say).toBe(true);
      }

      for (const slide of c.slides) {
        const here = Copy.of(c, slide.id);
        if (!here.length) continue;
        const fits = [x, y].some((z) => {
          // It may have gone along to another drawing in a join.
          const had = view(z.p).slides.find((s) => s.distance === slide.distance);
          if (!had) return false;
          const to = [...z.given.get(Copy.key(slide))!];
          const given = c.strokes.filter((s) => to.some((of) => Copy.from(s.id, of)));
          if (given.length) return given.some((s) => s.drawing === slide.id);
          // All of that ink was deleted, and what else was in the drawing or was added to it is left.
          const rest = Copy.of(view(z.p), had.id);
          return had.id === slide.id || here.some((s) => rest.some((o) => Copy.from(s.id, o.id)));
        });
        expect(fits, `${say}: ${slide.id} has a distance it was never given`).toBe(true);
      }
    }
  });
  it("merge the same ink, words and drawings from three copies in any order, when nothing was deleted", () => {
    // The layer can differ, when new ink is all that is left of a drawing that was moved and then joined to another.
    const content = (p: Project) => {
      const { strokes, notes } = ink(p);
      return [...strokes, ...notes].map(({ layer: _, ...t }) => t);
    };
    for (const seed of seeds(1000)) {
      const [x, y, z] = copies(seed, 3, false).map((c) => c.p);
      const one = content(merge(merge(x, y), z));
      for (const m of [merge(merge(x, z), y), merge(merge(y, z), x), merge(z, merge(y, x))]) expect(content(m), `seed ${seed}`).toEqual(one);
    }
  });
});

/** Someone who edits only what they drew, in an open project of their own. */
class Person {
  store: Store;
  /** Steps that can be undone without undoing a merge, which would delete what others drew. */
  private own = 0;
  private undone = 0;
  private rubbed = false;
  private removed: string[] = [];
  constructor(public name: string, p: Project, private pick: (n: number) => number, private tick: () => string) {
    this.store = new Store(p);
  }
  /** What a person drew, wrote and set in a project. Ink that was brought back can have another id. */
  static work(p: Project, name: string) {
    const c = view(p);
    const mine = <T extends { author: string }>(list: T[]) => list.filter((t) => t.author === name);
    const strokes = mine(c.strokes).map(({ layer, drawing, time, points }) => ({ layer, drawing, time, points }));
    const notes = mine(c.notes).map(({ layer, drawing, time, text, at }) => ({ layer, drawing, time, text, at }));
    const slides = c.slides.filter((s) => strokes.some((x) => x.drawing === s.id)).map((s) => `${s.id} ${s.distance}`);
    const order = (a: { time: string }, b: { time: string }) => (a.time < b.time ? -1 : 1);
    return { strokes: strokes.sort(order), notes: notes.sort(order), slides: slides.sort() };
  }
  get work() {
    return Person.work(this.store.project, this.name);
  }

  edit(): void {
    const { pick, store } = this;
    const c = view(store.project);
    const mine = c.strokes.filter((s) => s.author === this.name);
    const notes = c.notes.filter((n) => n.author === this.name);
    const time = this.tick();
    const one = <T>(list: T[]) => list[pick(list.length)];
    const s = mine.length ? one(mine) : null;
    const whole = new Set(mine.filter((x) => x.drawing === s?.drawing).map((x) => x.id));
    const at = (pick(s ? s.points.length / 4 : 1)) * 4;
    const layer = `l${pick(3)}`;
    const add = (p: Project) => edit.addStroke(p, V, { ...stroke(layer, wave(pick(300), Number(this.name) * 5000)), author: this.name, time });
    const rub = (p: Project) => edit.erase(p, V, [s!.points[at], s!.points[at + 1]], 4, false);
    const edits: ((p: Project) => Project)[] = !s ? [add] : [
      add,
      (p) => edit.moveStrokes(p, V, pick(3) ? whole : new Set([s.id]), 1 + pick(9), pick(9)),
      (p) => edit.relayerStrokes(p, V, pick(3) ? whole : new Set([s.id]), layer),
      (p) => edit.splitDrawing(p, V, new Set([s.id])),
      (p) => edit.joinDrawings(p, V, new Set([s.id, one(mine).id])),
      rub,
      (p) => edit.removeStrokes(p, V, new Set([s.id])),
      (p) => edit.setSlide(p, V, { id: s.drawing, distance: Date.parse(time), author: this.name, time }),
      (p) => edit.addNote(p, V, note(s.layer, { author: this.name, time, drawing: s.drawing })),
      (p) => (notes.length ? edit.setNote(p, V, one(notes).id, pick(6) ? time : "") : p),
    ];
    const change = one(edits);
    // Pieces of a line that was brought back look like new ink until they are sent. See also `send`.
    if (change === rub && c.strokes.some((x) => this.removed.includes(x.id))) return;
    const was = store.project;
    store.apply(change, V);
    if (store.project === was) return;
    this.own++;
    this.undone = 0;
    if (change === rub) this.rubbed = true;
  }
  /** Undoing a distance that was sent doesn't take it back, so that is left alone. */
  undo(): void {
    const { slides } = view(this.store.project);
    if (!this.own) return;
    this.store.undo();
    if (view(this.store.project).slides !== slides) return void this.store.redo();
    this.own--;
    this.undone++;
  }
  redo(): void {
    if (!this.undone) return;
    this.store.redo();
    this.own++;
    this.undone--;
  }
  send(): Project {
    const [from, at] = [this.store.project, this.tick()];
    const out = { ...this.store.stamped(at), modified: at };
    this.store.wentOut(out, from);
    this.removed = out.removed;
    if (this.rubbed) this.own = this.undone = 0;
    return out;
  }
  take(copy: Project): void {
    this.store.merged(merge(this.store.stamped(this.tick()), copy), V);
    this.removed = this.store.project.removed;
    this.own = this.undone = 0;
    this.rubbed = false;
  }
}

describe("people who edit only what they drew", () => {
  it("find it unchanged after any exchange of copies", () => {
    const empty = edit.setCanvas(base, V, { strokes: [], notes: [] });
    for (const seed of seeds(500)) {
      const pick = random(seed);
      seedIds(seed);
      let clock = Date.parse(day(2));
      const people = Array.from({ length: 2 + pick(2) }, (_, i) => {
        // Each machine's clock is off by its own amount.
        const off = pick(3) * 60_001;
        return new Person(`${i}`, empty, pick, () => new Date((clock += 1000 + pick(5000)) + off).toISOString());
      });
      const copies: Project[] = [];
      for (let i = 0; i < 40; i++) {
        const who = people[pick(people.length)];
        const what = pick(10);
        if (what < 6) who.edit();
        else if (what === 6) who.undo();
        else if (what === 7) who.redo();
        else if (what === 8 || !copies.length) copies.push(who.send());
        else {
          const { work } = who;
          who.take(copies[Math.max(0, copies.length - 1 - pick(4))]);
          expect(who.work, `seed ${seed}, step ${i}`).toEqual(work);
        }
      }
      const all = people.map((who) => who.send()).reduce(merge);
      for (const who of people) expect(Person.work(all, who.name), `seed ${seed}, ${who.name}`).toEqual(who.work);
    }
  });
});
