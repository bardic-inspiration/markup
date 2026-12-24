/** Changes to saved strokes and notes, and what is left of them when copies are merged. */

import { describe, expect, it } from "vitest";
import { stamp } from "../src/core/changes.ts";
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
    expect(view(out).strokes.map((s) => s.changed)).toEqual([day(2), undefined, undefined, undefined]);
    // Saved again without a change to it, the time stays.
    expect(line(stamp(recaption(p), out, day(3)), "a1").changed).toBe(day(2));
    expect(line(stamp(nudge(out, "b1", 1), out, day(3)), "a1").changed).toBe(day(2));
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
    expect(line(back, "a1").changed).toBe("2027-01-09T00:00:00.001Z");
    expect(line(merge(ahead, { ...back, modified: day(3) }), "a1").points[0]).toBe(10);
  });
  it("marks a stroke that was deleted and is back, and pieces of a drawing that changed layers", () => {
    const without = saved(edit.removeStrokes(base, V, new Set(["a1"])), base, 2);
    expect(line(stamp(base, without, day(3)), "a1").changed).toBe(day(3));
    const moved = edit.relayerStrokes(base, V, new Set(["a1", "a2"]), "l1");
    const rubbed = edit.erase(moved, V, [line(base, "a1").points[60], line(base, "a1").points[61]], 3, false);
    const pieces = view(stamp(rubbed, base, day(2))).strokes.filter((s) => s.drawing === "a1");
    expect(pieces).toHaveLength(3);
    expect(pieces.every((s) => s.changed === day(2))).toBe(true);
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
    expect(line(now, "a1").changed).toBe(day(4));
    for (const m of [merge(now, reply), merge(reply, now)]) expect(line(m, "a1").points[0]).toBe(0);
  });
  it("stamps unsaved edits before it takes in a copy", () => {
    const store = new Store(base);
    store.apply((p) => nudge(p, "a1", 5));
    store.merged(merge(store.stamped(day(2)), saved(nudge(base, "b1", 5), base, 3)), V);
    expect(line(store.project, "a1").points[0]).toBe(5);
    // What the copy changed isn't changed here.
    const next = store.stamped(day(9));
    expect(["a1", "b1"].map((id) => line(next, id).changed)).toEqual([day(2), day(3)]);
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

const seeds = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

describe("random edits to copies", () => {
  it("merge the same both ways, on one layer per drawing, with no distance on ink it wasn't given to", () => {
    for (const seed of seeds(4000)) {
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
          if (!view(z.p).slides.some((s) => s.id === slide.id && s.distance === slide.distance)) return false;
          const to = [...z.given.get(Copy.key(slide))!];
          const given = c.strokes.filter((s) => to.some((of) => Copy.from(s.id, of)));
          if (given.length) return given.some((s) => s.drawing === slide.id);
          if (!Copy.of(view(z.p), slide.id).length) return false;
          // All of that ink was deleted, and the rest of the drawing is left, or what was added to it.
          const before = here.flatMap((s) => view(z.p).strokes.filter((o) => Copy.from(s.id, o.id)));
          return !before.length || before.some((s) => s.drawing === slide.id);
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
