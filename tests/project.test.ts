import { describe, expect, it } from "vitest";
import * as edit from "../src/core/edit.ts";
import { allIds, projectFiles, readProject, readZip, withRemovals, zip } from "../src/core/format.ts";
import { merge } from "../src/core/merge.ts";
import { newCanvas, newProject, nextName, stacked } from "../src/core/model.ts";
import { Store } from "../src/core/store.ts";
import { persp, sample, stroke, wave } from "./helpers.ts";

const decode = (b: Uint8Array) => new TextDecoder().decode(b);

describe("files", () => {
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
    files.set("project.json", new TextEncoder().encode(decode(files.get("project.json")!).replace("markup/0.1", "markup/0.9")));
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
  it("takes the later review status and refuses other projects", async () => {
    const mine = await sample();
    const id = mine.project.canvases[0].id;
    const theirs = edit.setCanvas(mine.project, id, { review: { status: "done", by: "Ada", at: "2026-12-23T00:00:00Z" } });
    const m = merge(mine, { project: theirs, assets: mine.assets });
    expect(m.bundle.project.canvases[0].review.status).toBe("done");
    expect(() => merge(mine, { project: newProject("Other"), assets: new Map() })).toThrow(/different project/);
  });
});
