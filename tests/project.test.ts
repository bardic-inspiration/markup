import { describe, expect, it } from "vitest";
import * as edit from "../src/core/edit.ts";
import { allIds, type Bundle, type Files, projectFiles, readProject, readZip, withRemovals, zip } from "../src/core/format.ts";
import { stamp } from "../src/core/changes.ts";
import { merge } from "../src/core/merge.ts";
import { mergeNews, run } from "../src/core/commands.ts";
import { newCanvas, newProject, nextName, type Project, SCHEMA, type Slide, stacked } from "../src/core/model.ts";
import { Store } from "../src/core/store.ts";
import { note, persp, sample, stroke, wave } from "./helpers.ts";

const decode = (b: Uint8Array) => new TextDecoder().decode(b);

/** The sample with notes and slides on its view. */
async function noted(): Promise<Bundle> {
  const b = await sample();
  const view = b.project.canvases[1];
  const [layer] = b.project.layers;
  const top = edit.addLayer(b.project, "topic");
  const project = edit.setCanvas(top.project, view.id, {
    notes: [note(layer.id, { id: "n1", drawing: view.strokes[0].id, text: 'Two\nlines, "quoted"' }), note(top.layer.id, { id: "n2" })],
    slides: [slide(view.strokes[0].id, 12.5, "2026-12-22T12:00:00Z"), slide(view.strokes[1].id, null, "2026-12-22T12:00:00Z")],
  });
  return { ...b, project };
}

const slide = (id: string, distance: number | null, time: string): Slide => ({ id, distance, author: "", time });

/** Files as a version that wrote 0.1 left them. */
function before(files: Files): Files {
  return new Map([...files].map(([path, bytes]) => {
    if (!path.endsWith(".json")) return [path, bytes];
    const data = JSON.parse(decode(bytes));
    data.schema = "markup/0.1";
    delete data.slides;
    if (path.startsWith("canvases/")) for (const g of data.layers) {
      delete g.notes;
      for (const s of g.strokes) delete s.drawing;
    }
    return [path, new TextEncoder().encode(JSON.stringify(data))];
  }));
}

const reads = (files: Files) => readProject(async (p) => files.get(p)!);

describe("files", () => {
  it("round-trips notes and slides through a folder and a zip", async () => {
    const b = await noted();
    const files = new Map([...projectFiles(b.project), ...b.assets]);
    expect((await reads(files)).project).toEqual(b.project);
    expect((await readZip(zip(files))).project).toEqual(b.project);
  });
  it("opens a 0.1 folder and zip with drawings, and no notes or slides", async () => {
    const b = await sample();
    const view = b.project.canvases[1];
    const near = { ...stroke(b.project.layers[0].id, wave(300, 410)), id: "near" };
    const first = view.strokes[0];
    near.time = new Date(Date.parse(first.time) + 1000).toISOString();
    // Listed last, and drawn second.
    const project = edit.setCanvas(b.project, view.id, { strokes: [...view.strokes, near] });
    const files = before(new Map([...projectFiles(project), ...b.assets]));
    const opened = (await reads(files)).project;
    expect(opened.schema).toBe(SCHEMA);
    expect(opened.canvases[1]).toMatchObject({ notes: [], slides: [] });
    expect(opened.canvases[1].strokes.map((s) => s.drawing)).toEqual([first.id, view.strokes[1].id, first.id]);
    expect((await readZip(zip(files))).project).toEqual(opened);
    expect((await reads(new Map([...projectFiles(opened), ...b.assets]))).project).toEqual(opened);
  });
  it("gives two copies of a 0.1 project the same drawings, so they merge", async () => {
    const b = await sample();
    const view = b.project.canvases[1];
    const copy = edit.addStroke(b.project, view.id, stroke(b.project.layers[0].id, wave(0, 0), { id: "theirs" }));
    const open = (p: Project) => reads(before(new Map([...projectFiles(p), ...b.assets])));
    const [mine, theirs] = [await open(b.project), await open(copy)];
    const shared = (p: Project) => p.canvases[1].strokes.filter((s) => s.id !== "theirs");
    expect(shared(theirs.project)).toEqual(shared(mine.project));
    expect(merge(mine, theirs)).toMatchObject({ strokes: 1, notes: 0 });
  });
  it("keeps a move when a 0.1 copy saved later comes back, and takes its new ink", async () => {
    const b = await sample();
    const view = b.project.canvases[1];
    const [line] = view.strokes;
    const at = "2027-01-01T00:00:00.000Z";
    const moved = { ...stamp(edit.moveStrokes(b.project, view.id, new Set([line.id]), 5, 0), b.project, at), modified: at };
    const drawn = edit.addStroke(b.project, view.id, stroke(b.project.layers[0].id, wave(0, 0), { id: "theirs" }));
    const old = await reads(before(new Map([...projectFiles({ ...drawn, modified: "2027-01-02T00:00:00.000Z" }), ...b.assets])));
    for (const m of [merge({ ...b, project: moved }, old), merge(old, { ...b, project: moved })]) {
      const strokes = new Map(m.bundle.project.canvases[1].strokes.map((s) => [s.id, s]));
      expect(strokes.get(line.id)!.points).toEqual(moved.canvases[1].strokes[0].points);
      expect(strokes.has("theirs")).toBe(true);
    }
  });
  it("says what is wrong with a bad 0.1 file", async () => {
    const b = await sample();
    const files = before(new Map([...projectFiles(b.project), ...b.assets]));
    const path = `canvases/${b.project.canvases[0].id}.json`;
    for (const [layers, problem] of [["ink", /layers must be array/], [[{ layer: "layer", strokes: [null] }], /strokes\/0 must be object/]] as const) {
      const data = JSON.parse(decode(files.get(path)!));
      const bad = new Map(files).set(path, new TextEncoder().encode(JSON.stringify({ ...data, layers })));
      await expect(reads(bad)).rejects.toThrow(problem);
    }
  });
  it("round-trips through a folder and a zip", async () => {
    const b = await sample();
    const files = new Map([...projectFiles(b.project), ...b.assets]);
    const back = await readProject(async (p) => files.get(p)!);
    expect(back.project).toEqual(b.project);
    expect((await readZip(zip(files))).project).toEqual(b.project);
  });
  it("opens a zip made from the folder itself", async () => {
    const b = await sample();
    const files = new Map([...projectFiles(b.project), ...b.assets]);
    const nested = new Map([...files].map(([k, v]) => [`site.markup/${k}`, v]));
    expect((await readZip(zip(nested))).project.id).toBe(b.project.id);
  });
  it("keeps a stroke on one line, with sorted keys", async () => {
    const b = await sample();
    const file = decode(projectFiles(b.project).get(`canvases/${b.project.canvases[1].id}.json`)!);
    const points = file.split("\n").filter((l) => l.includes('"points"'));
    expect(points).toHaveLength(2);
    const top = [...file.matchAll(/^ {2}"(\w+)"/gm)].map((m) => m[1]);
    expect(top).toEqual([...top].sort());
  });
  it("says what is wrong with a bad file", async () => {
    const b = await sample();
    const files = projectFiles(b.project);
    const id = b.project.canvases[0].id;
    const read = async (p: string) => files.get(p) ?? b.assets.get(p)!;
    const good = files.get(`canvases/${id}.json`)!;
    files.set(`canvases/${id}.json`, new TextEncoder().encode(decode(good).replace('"#c8102e"', '"red"')));
    await expect(readProject(read)).rejects.toThrow(/canvases\/.*color/);
    files.set(`canvases/${id}.json`, good);
    files.set("project.json", new TextEncoder().encode(decode(files.get("project.json")!).replace("bases/plan.pdf", "../secret")));
    await expect(readProject(read)).rejects.toThrow(/outside the project/);
    files.set("project.json", new TextEncoder().encode(decode(files.get("project.json")!).replace(SCHEMA, "markup/0.9")));
    await expect(readProject(read)).rejects.toThrow(/format markup\/0.9/);
  });
});

it("refuses colors and ids that could carry markup", async () => {
  const b = await sample();
  for (const bad of [
    { authors: [{ id: "a", name: "A", color: '"><img src=x onerror=alert(1)>' }] },
    { layers: [{ ...b.project.layers[0], id: '"><script>' }] },
  ]) {
    const files = projectFiles({ ...b.project, canvases: [], ...bad });
    await expect(readProject(async (p) => files.get(p) ?? b.assets.get(p)!)).rejects.toThrow(/project.json is not valid/);
  }
});

describe("edits", () => {
  const base = newProject();
  const canvas = newCanvas(base, "View", [1440, 900], persp);
  const p0 = edit.addCanvas(base, canvas);
  const layer = p0.layers[0].id;

  it("erases by area or by stroke, and not on hidden layers", () => {
    const p = edit.addStroke(p0, canvas.id, stroke(layer, [[0, 0], [100, 0]], { straight: true }));
    expect(edit.erase(p, canvas.id, [50, 0], 5, false).canvases[0].strokes).toHaveLength(2);
    expect(edit.erase(p, canvas.id, [50, 0], 5, true).canvases[0].strokes).toHaveLength(0);
    expect(edit.erase(p, canvas.id, [50, 90], 5, true)).toBe(p);
    expect(edit.erase(edit.showLayer(p, layer, false), canvas.id, [50, 0], 5, true).canvases[0].strokes).toHaveLength(1);
  });
  it("keeps every point's moment through repeated erasing", () => {
    const line = stroke(layer, Array.from({ length: 21 }, (_, i) => [i * 10, 0]), { time: "2026-12-22T10:00:00Z" });
    line.points = line.points.map((v, i) => (i % 4 === 3 ? (v / 8) * 997 : v));
    // Each x was drawn at one moment, so a point's x says what its moment has to be.
    const moment = (x: number) => Date.parse(line.time) + Math.round((x / 10) * 997);
    const check = (p: typeof p0) => {
      for (const s of p.canvases[0].strokes) {
        expect(s.points[3]).toBe(0);
        for (let i = 0; i < s.points.length; i += 4)
          expect(Date.parse(s.time) + s.points[i + 3]).toBe(moment(s.points[i]));
      }
    };
    const once = edit.erase(edit.addStroke(p0, canvas.id, line), canvas.id, [73, 0], 4, false);
    const [first, second] = once.canvases[0].strokes;
    expect(first.time).toBe(line.time);
    expect(second.time).not.toBe(line.time);
    check(once);
    const twice = edit.erase(once, canvas.id, [147, 0], 4, false);
    expect(twice.canvases[0].strokes).toHaveLength(3);
    check(twice);
  });
  it("shows one option at a time", () => {
    const a = edit.addLayer(p0, "option");
    const b = edit.addLayer(a.project, "option");
    expect([a.layer.name, b.layer.name]).toEqual(["Option A", "Option B"]);
    const shown = (p: typeof p0) => p.layers.filter((l) => l.visible).map((l) => l.name);
    expect(shown(b.project)).toEqual(["Markup", "Option B"]);
    expect(shown(edit.showLayer(b.project, a.layer.id, true))).toEqual(["Markup", "Option A"]);
  });
  it("stacks ink by layer, then order", () => {
    const { project, layer: top } = edit.addLayer(p0, "topic");
    let p = edit.addStroke(project, canvas.id, stroke(top.id, wave(0, 0), { id: "over" }));
    p = edit.addStroke(p, canvas.id, stroke(layer, wave(0, 0), { id: "under" }));
    expect(stacked(p, p.canvases[0]).map((s) => s.id)).toEqual(["under", "over"]);
  });
  it("moves, relayers and removes selections", () => {
    const p = edit.addStroke(p0, canvas.id, stroke(layer, [[0, 0], [10, 0]], { id: "a" }));
    const ids = edit.lasso(p, p.canvases[0], [[-5, -5], [20, -5], [20, 5], [-5, 5]]);
    expect([...ids]).toEqual(["a"]);
    expect(edit.moveStrokes(p, canvas.id, ids, 5, 7).canvases[0].strokes[0].points.slice(0, 2)).toEqual([5, 7]);
    expect(edit.removeStrokes(p, canvas.id, ids).canvases[0].strokes).toHaveLength(0);
  });
  it("replaces an untouched blank sheet and lays pages in a row", () => {
    const blank = { kind: "blank" as const, name: "Sheet", file: null, page: null, size: [1600, 1000] as [number, number], scale: 1 };
    const page = (n: number) => ({ ...blank, kind: "pdf" as const, name: `plans p${n}`, file: "bases/a.pdf", page: n, size: [842, 595] as [number, number] });
    let p = edit.addSheets(newProject(), [blank], null);
    expect(p.canvases[0].name).toBe("Sheet 01");
    p = edit.addSheets(p, [page(1), page(2)], null);
    expect(p.canvases.map((c) => c.name)).toEqual(["plans p1", "plans p2"]);
    expect(p.canvases[1].pose.position[0]).toBeGreaterThan(p.canvases[0].pose.position[0] + 842 * (0.0254 / 72));
    const near = edit.arrangeSheets(p, { min: [0, 0, 0], max: [50, 20, 10] });
    const s = near.bases[0] as { position: number[]; scale: number; size: number[] };
    expect(s.position[1] + s.size[1] * s.scale).toBeLessThan(0);
    expect(near.canvases[0].pose.target[1]).toBeLessThan(0);
  });
  it("numbers names past the highest", () => {
    expect(nextName(edit.addCanvas(p0, { ...canvas, name: "View 07" }), "View")).toBe("View 08");
  });
});

describe("history", () => {
  it("undoes and redoes, one step per drag, leaving visibility alone", () => {
    const store = new Store(newProject());
    const c = newCanvas(store.project, "View", [10, 10], persp);
    const layer = store.project.layers[0].id;
    store.apply((p) => edit.addCanvas(p, c), c.id);
    store.hold();
    for (let i = 0; i < 5; i++) store.apply((p) => edit.addStroke(p, c.id, stroke(layer, [[i, 0], [i, 9]])));
    store.release(c.id);
    store.apply((p) => edit.showLayer(p, layer, false), null, false);
    expect(store.undo()).toBe(c.id);
    expect(store.project.canvases[0].strokes).toHaveLength(0);
    expect(store.project.layers[0].visible).toBe(false);
    store.redo();
    expect(store.project.canvases[0].strokes).toHaveLength(5);
    store.undo();
    store.undo();
    expect(store.project.canvases).toHaveLength(0);
    expect(store.undo()).toBeUndefined();
  });
});

describe("merging a reviewer's copy", () => {
  it("adds their ink and views, and honours deletions on both sides", async () => {
    const mine = await sample();
    const view = mine.project.canvases[1];
    const layer = mine.project.layers[0].id;
    const saved = allIds(mine.project);

    let theirs = edit.addStroke(mine.project, view.id, stroke(layer, wave(0, 0), { id: "theirs" }));
    theirs = edit.addCanvas(theirs, newCanvas(theirs, "View", [800, 600], persp));
    theirs = edit.removeStrokes(theirs, view.id, new Set([view.strokes[0].id]));
    theirs = withRemovals({ ...theirs, modified: "2027-01-01T00:00:00Z" }, saved);

    let ours = edit.addStroke(mine.project, view.id, stroke(layer, wave(0, 0), { id: "ours" }));
    ours = withRemovals(edit.removeStrokes(ours, view.id, new Set([view.strokes[1].id])), saved);

    const m = merge({ project: ours, assets: mine.assets }, { project: theirs, assets: mine.assets });
    expect(m.bundle.project.canvases[1].strokes.map((s) => s.id)).toEqual(["ours", "theirs"]);
    expect([m.strokes, m.canvases]).toEqual([1, 1]);
    // Merging the same copy again changes nothing.
    expect(merge(m.bundle, { project: theirs, assets: mine.assets })).toMatchObject({ strokes: 0, canvases: 0 });
  });
  it("keeps notes from both copies, and deletions from either", async () => {
    const mine = await noted();
    const view = mine.project.canvases[1];
    const layer = mine.project.layers[0].id;
    const saved = allIds(mine.project);
    const write = (id: string, without: string) => {
      const notes = [...view.notes.filter((n) => n.id !== without), note(layer, { id })];
      return withRemovals(edit.setCanvas(mine.project, view.id, { notes }), saved);
    };
    const theirs = { ...mine, project: write("theirs", "n1") };
    const m = merge({ ...mine, project: write("ours", "") }, theirs);
    expect(m.bundle.project.canvases[1].notes.map((n) => n.id)).toEqual(["n2", "ours", "theirs"]);
    expect([m.strokes, m.notes, m.canvases]).toEqual([0, 1, 0]);
    const again = merge(m.bundle, theirs);
    expect(again.bundle.project).toEqual(m.bundle.project);
    expect(again).toMatchObject({ strokes: 0, notes: 0, canvases: 0 });
    // Ours deleted, theirs still there.
    expect(merge(theirs, mine).bundle.project.canvases[1].notes.map((n) => n.id)).toEqual(["n2", "theirs"]);
  });
  it("takes the later slide, a reset included, also when the drawing's first stroke is gone", async () => {
    const mine = await noted();
    const view = mine.project.canvases[1];
    const [a, b] = view.strokes.map((s) => s.id);
    const theirs = edit.setCanvas(mine.project, view.id, {
      slides: [slide(a, null, "2026-12-23T00:00:00Z"), slide(b, 3, "2026-12-21T00:00:00Z"), slide("new", 4, "2026-12-21T00:00:00Z")],
    });
    const ours = { ...mine, project: { ...mine.project, removed: [a], modified: "2027-01-01T00:00:00Z" } };
    const m = merge(ours, { ...mine, project: theirs });
    expect(m.bundle.project.canvases[1].slides.map((s) => [s.id, s.distance])).toEqual([[a, null], [b, null], ["new", 4]]);
    expect(merge(m.bundle, { ...mine, project: theirs }).bundle.project).toEqual(m.bundle.project);
  });
  it("keeps a join with its distance, and never leaves that on the drawing without the ink it was for", async () => {
    const start = await sample();
    const { project, layer: top } = edit.addLayer(start.project, "topic");
    const mine = { ...start, project };
    const view = mine.project.canvases[1];
    const [a, b] = view.strokes.map((s) => s.id);
    const [early, late] = ["2026-12-22T12:00:00Z", "2026-12-23T12:00:00Z"];
    const copy = (project: Project, day: string): Bundle => {
      const modified = `${day}T12:00:00.000Z`;
      return { ...mine, project: { ...stamp(project, mine.project, modified), modified } };
    };
    const join = (p: Project) => edit.joinDrawings(p, view.id, new Set([a, b]));
    const distances = (x: Bundle, y: Bundle) => {
      const [m, n] = [merge(x, y), merge(y, x)].map((r) => r.bundle.project.canvases[1]);
      const of = (c: typeof m) => Object.fromEntries(c.slides.map((s) => [s.id, s.distance]));
      expect(of(m)).toEqual(of(n));
      expect(merge(merge(x, y).bundle, y).bundle.project).toEqual(merge(x, y).bundle.project);
      return of(m);
    };
    const far = edit.setSlide(mine.project, view.id, slide(b, 10, late));
    const joined = join(far);
    expect(joined.canvases[1].slides).toEqual([slide(a, 10, late)]);
    // Joined in the earlier copy, also when the other only moved the ink.
    const nudged = edit.moveStrokes(far, view.id, new Set([b]), 1, 0);
    for (const theirs of [far, nudged]) expect(distances(copy(joined, "2026-12-24"), copy(theirs, "2026-12-25"))).toEqual({ [a]: 10 });
    expect(distances(copy(joined, "2026-12-24"), copy(mine.project, "2026-12-25"))).toEqual({ [a]: 10 });
    // Put on another layer in the later copy, `b` stays apart there, and `a` alone was never given the distance.
    const apart = (p: Project) => edit.relayerStrokes(p, view.id, new Set([b]), top.id);
    expect(distances(copy(joined, "2026-12-24"), copy(apart(far), "2026-12-25"))).toEqual({ [b]: 10 });
    // Set in the copy that joined them too, so the later one never had the distance.
    expect(distances(copy(joined, "2026-12-24"), copy(apart(mine.project), "2026-12-25"))).toEqual({});
    // `a` had one of its own, which the join replaced.
    const both = edit.setSlide(far, view.id, slide(a, 5, early));
    expect(distances(copy(join(both), "2026-12-24"), copy(apart(both), "2026-12-25"))).toEqual({ [a]: 5, [b]: 10 });
    // Set in the other copy only, it goes along with the join, unless the drawing has a later one.
    const plain = copy(join(mine.project), "2026-12-25");
    expect(distances(plain, copy(far, "2026-12-24"))).toEqual({ [a]: 10 });
    const own = edit.setSlide(join(mine.project), view.id, slide(a, 7, "2026-12-24T12:00:00Z"));
    expect(distances(copy(own, "2026-12-25"), copy(far, "2026-12-24"))).toEqual({ [a]: 7 });
    // Joined in the later copy, the join holds, and so does its distance.
    expect(distances(copy(joined, "2026-12-25"), copy(far, "2026-12-24"))[a]).toBe(10);
  });
  it("keeps a distance set in one copy for a drawing that the later copy split or joined", async () => {
    const mine = await sample();
    const view = mine.project.canvases[1];
    const layer = mine.project.layers[0].id;
    const [a, b] = view.strokes.map((s) => s.id);
    const more = edit.setCanvas(mine.project, view.id, { strokes: [...view.strokes, stroke(layer, wave(0, 0), { id: "part", drawing: a })] });
    const ours = { ...mine, project: { ...edit.setSlide(more, view.id, slide(a, 7, "2026-12-23T12:00:00Z")), modified: "2026-12-24" } };
    for (const change of [edit.splitDrawing(more, view.id, new Set(["part"])), edit.joinDrawings(more, view.id, new Set([a, b]))]) {
      const m = merge(ours, { ...mine, project: { ...change, modified: "2026-12-25" } });
      expect(m.bundle.project.canvases[1].slides.map((s) => [s.id, s.distance])).toEqual([[a, 7]]);
    }
    // More ink on a drawing with a distance, which the later copy joined to another.
    const far = edit.setSlide(mine.project, view.id, slide(b, 10, "2026-12-23T12:00:00Z"));
    const drawn = edit.setCanvas(far, view.id, (c) => ({ ...c, strokes: [...c.strokes, stroke(layer, wave(0, 0), { id: "new", drawing: b })] }));
    const joined = edit.joinDrawings(far, view.id, new Set([a, b]));
    const m = merge({ ...mine, project: { ...drawn, modified: "2026-12-24" } }, { ...mine, project: { ...joined, modified: "2026-12-25" } });
    expect(m.bundle.project.canvases[1].slides.find((s) => s.id === b)?.distance).toBe(10);
  });
  it("leaves no distance on the rest when a part joined back was regrouped in the later copy", async () => {
    const start = await sample();
    const { project, layer: top } = edit.addLayer(start.project, "topic");
    const mine = { ...start, project };
    const view = mine.project.canvases[1];
    const [a] = view.strokes.map((s) => s.id);
    const part = stroke(mine.project.layers[0].id, wave(0, 0), { id: "part", drawing: a });
    const split = edit.splitDrawing(edit.setCanvas(mine.project, view.id, { strokes: [...view.strokes, part] }), view.id, new Set(["part"]));
    const copy = (p: Project, modified: string): Bundle => ({ ...mine, project: { ...stamp(p, split, modified), modified } });
    const off = split.canvases[1].strokes.at(-1)!.drawing;
    const far = edit.setSlide(split, view.id, slide(off, 9, "2026-12-23T12:00:00Z"));
    const joined = copy(edit.joinDrawings(far, view.id, new Set([a, "part"])), "2026-12-24T12:00:00.000Z");
    const apart = (p: Project) => copy(edit.relayerStrokes(p, view.id, new Set(["part"]), top.id), "2026-12-25T12:00:00.000Z");
    const slides = (theirs: Bundle) => merge(joined, theirs).bundle.project.canvases[1].slides.map((s) => [s.id, s.distance]);
    expect(slides(apart(far))).toEqual([[off, 9]]);
    // Also when the later copy never had the distance, which looks like a split that it made.
    expect(slides(apart(split))).toEqual([]);
  });
  it("keeps a drawing on one layer when one copy moved it and the other rubbed part of it out", async () => {
    const mine = await noted();
    const view = mine.project.canvases[1];
    const [, top] = mine.project.layers;
    const [line] = view.strokes;
    const saved = allIds(mine.project);
    const rubbed = withRemovals(edit.erase(mine.project, view.id, [line.points[60], line.points[61]], 3, false), saved);
    const moved = { ...edit.relayerStrokes(mine.project, view.id, new Set([line.id]), top.id), modified: "2027-01-01T00:00:00Z" };
    const theirs = { ...mine, project: moved };
    const m = merge({ ...mine, project: rubbed }, theirs);
    const c = m.bundle.project.canvases[1];
    const pieces = c.strokes.filter((s) => s.drawing === line.drawing);
    expect(pieces.map((s) => s.layer)).toEqual([top.id, top.id]);
    expect(c.notes.find((n) => n.id === "n1")!.layer).toBe(top.id);
    expect(merge(m.bundle, theirs).bundle.project).toEqual(m.bundle.project);
  });
  it("says what a merge brought, in the app and on the command line", async () => {
    const mine = await sample();
    const view = mine.project.canvases[1];
    const theirs = edit.setCanvas(mine.project, view.id, { notes: [note(mine.project.layers[0].id), note(mine.project.layers[0].id)] });
    const moved = edit.moveStrokes(edit.setCanvas(theirs, view.id, (c) => ({ ...c, notes: [] })), view.id, new Set([view.strokes[0].id]), 1, 0);
    const host = { open: async (p: string) => (p === "mine" ? mine : { ...mine, project: theirs }), save: async () => {} };
    const { lines } = await run({ name: "merge", project: "mine", copies: ["theirs"] }, host as never);
    expect(lines).toEqual(["theirs: 0 strokes, 2 notes, 0 views added, 0 changed"]);
    expect(merge(mine, { ...mine, project: { ...moved, modified: "2027-01-01" } })).toMatchObject({ strokes: 0, notes: 0, changed: 1 });
    expect(merge(mine, { ...mine, project: withRemovals(edit.removeStrokes(theirs, view.id, new Set([view.strokes[0].id])), allIds(theirs)) })).toMatchObject({ notes: 2, changed: 1 });
    const say = (strokes: number, notes: number, canvases: number, changed = 0) => mergeNews({ bundle: mine, strokes, notes, canvases, changed });
    expect(say(0, 0, 0)).toBe("Merged. This copy had no new or changed ink or notes.");
    expect(say(0, 1, 0)).toBe("Merged 1 note.");
    expect(say(2, 1, 1)).toBe("Merged 2 strokes, 1 note and 1 new view.");
    expect(say(0, 0, 0, 2)).toBe("Merged 2 changes.");
  });
  it("takes the later review status and refuses other projects", async () => {
    const mine = await sample();
    const id = mine.project.canvases[0].id;
    const theirs = edit.setCanvas(mine.project, id, { review: { status: "done", by: "Ada", at: "2026-12-23T00:00:00Z" } });
    const m = merge(mine, { project: theirs, assets: mine.assets });
    expect(m.bundle.project.canvases[0].review.status).toBe("done");
    expect(() => merge(mine, { project: newProject("Other"), assets: new Map() })).toThrow(/different project/);
  });
});
