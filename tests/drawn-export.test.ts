import { describe, expect, it } from "vitest";
import { type Host, parseArgs, run } from "../src/core/commands.ts";
import { exportProject, type ExportRequest, type Raster } from "../src/core/export/index.ts";
import type { Bundle, Files } from "../src/core/format.ts";
import { type Canvas, newLayer, type Project, type Vec2 } from "../src/core/model.ts";
import { note, raster, stroke } from "./helpers.ts";
import { LAYER, over, sightOf, sketched } from "./sketches.ts";

/** Draws nothing, and sees the library as the captured views do. */
const seeing: Raster = { ...raster, sight: async (c) => sightOf(c.name) };

/** Lines up from a corner of the library's roof, in View 13. */
const FRAME: Vec2[] = [[490, 625], [490, 520], [640, 508], [648, 628]];
const path = (corners: Vec2[]) =>
  corners.flatMap((b, i) => {
    if (!i) return [b];
    const a = corners[i - 1];
    return Array.from({ length: 14 }, (_, k) => [0, 1].map((x) => a[x] + ((b[x] - a[x]) * (k + 1)) / 14));
  });
/** Views 11 to 13 show one volume, and this line of View 13 only the others place. */
const FRAGMENT = "om179808957597316";
/** A drawing of View 1 that stands on the ground. */
const STANDING = "om17980780064580";
/** A drawing of View 9 that nothing places. */
const UNPLACED = "om17980791266305";

interface Listed {
  id: string;
  layer: string;
  strokes: string[];
  notes: string[];
  bounds: number[];
  computed: null | {
    how: string;
    support: number;
    lines: { stroke: string; from: number[]; to: number[] }[];
    plane: null | { point: number[]; normal: number[] };
    box: { min: number[]; max: number[] };
  };
}

/** The captured views go by their names, spaces and all, which an export doesn't allow as ids. */
const captured = (names: string[]) => over(names.map((n) => ({ ...sketched(n), id: n.replace(" ", "-") })));

const decode = (files: Files, name: string) => JSON.parse(new TextDecoder().decode(files.get(name)));
async function listed(p: Project, request: Partial<ExportRequest> = {}, r = seeing): Promise<Map<string, Listed[]>> {
  const { files } = await exportProject({ project: p, assets: new Map() }, { formats: ["json"], ...request }, r);
  return new Map(decode(files, "markup.json").views.map((v: { name: string; drawings: Listed[] }) => [v.name, v.drawings]));
}
const one = (views: Map<string, Listed[]>, id: string) => [...views.values()].flat().find((d) => d.id === id)!;

const extension = () => captured(["View 11", "View 12", "View 13"]);
// Depth pictures are slow to work out by hand, so that is done before the tests are timed.
for (const name of ["View 1", "View 9", "View 11", "View 12", "View 13"]) sightOf(name).depth(0, 0);
const change = (p: Project, name: string, more: (c: Canvas) => Partial<Canvas>): Project => ({
  ...p,
  canvases: p.canvases.map((c) => (c.name === name ? { ...c, ...more(c) } : c)),
});

describe("drawings in markup.json", () => {
  it("lists every view's drawings, with their strokes, notes and computed place", async () => {
    let p = captured(["View 1", "View 9", "View 11", "View 12", "View 13"]);
    p = change(p, "View 1", () => ({
      notes: [
        note(LAYER, { id: "about", drawing: STANDING }),
        note(LAYER, { id: "view" }),
        note(LAYER, { id: "gone", drawing: "s-erased" }),
      ],
    }));
    const views = await listed(p);
    for (const c of p.canvases) {
      const drawings = views.get(c.name)!;
      expect(drawings.map((d) => d.id)).toEqual([...new Set(c.strokes.map((s) => s.drawing))]);
      for (const d of drawings) {
        expect(d.layer).toBe(LAYER);
        expect(d.strokes).toEqual(c.strokes.filter((s) => s.drawing === d.id).map((s) => s.id));
        expect(d.bounds).toHaveLength(4);
      }
    }
    expect(one(views, STANDING).notes).toEqual(["about"]);
    expect([...views.values()].flat().flatMap((d) => d.notes)).toEqual(["about"]);

    const stands = one(views, STANDING).computed!;
    expect(stands).toMatchObject({ how: "ground", support: 0.3, lines: [] });
    expect(stands.plane!.point).toHaveLength(3);
    expect(Math.hypot(...stands.plane!.normal)).toBeCloseTo(1);
    expect(one(views, UNPLACED).computed).toBeNull();
    expect(one(views, FRAGMENT).computed).toMatchObject({ how: "views", plane: null });
    const lined = views.get("View 11")!.find((d) => d.computed?.how === "edges")!.computed!;
    expect(lined.plane).toBeNull();
    expect(lined.lines.length).toBeGreaterThan(0);
    for (const l of lined.lines) {
      for (const v of [l.from, l.to]) v.forEach((n, i) => expect(n >= lined.box.min[i] - 1e-6 && n <= lined.box.max[i] + 1e-6).toBe(true));
    }
  });

  it("says when a place was set by hand", async () => {
    const p = change(captured(["View 9"]), "View 9", () => ({
      slides: [{ id: UNPLACED, distance: 30, author: "", time: "2026-12-24T12:00:00Z" }],
    }));
    expect(one(await listed(p), UNPLACED).computed).toMatchObject({ how: "hand", support: 1 });
  });

  it("places lines drawn up from an edge of the model", async () => {
    const p = change(captured(["View 13"]), "View 13", () => ({ strokes: [stroke(LAYER, path(FRAME), { id: "frame" })] }));
    expect(one(await listed(p), "frame").computed).toMatchObject({ how: "edges" });
  });

  it("lists only the views chosen, placed with the help of those left out", async () => {
    const all = await listed(extension());
    const some = await listed(extension(), { views: ["View 13"] });
    expect([...some.keys()]).toEqual(["View 13"]);
    expect(some.get("View 13")).toEqual(all.get("View 13"));
    expect(one(some, FRAGMENT).computed!.how).toBe("views");
  });

  it("lists only the layers chosen, placed with the help of those left out", async () => {
    const own = { ...newLayer("Own", "topic"), id: "own" };
    const p = change(extension(), "View 13", (c) => ({ strokes: c.strokes.map((s) => ({ ...s, layer: own.id })) }));
    const views = await listed({ ...p, layers: [...p.layers, own] }, { layers: ["own"] });
    expect(views.get("View 11")).toEqual([]);
    expect(one(views, FRAGMENT).computed!.how).toBe("views");
  });

  it("places nothing where there is nothing to see", async () => {
    const views = await listed(extension(), {}, raster);
    expect([...views.values()].flat().map((d) => d.computed)).toContain(null);
    expect([...views.values()].flat().every((d) => d.computed === null)).toBe(true);
  });

  it("is the same from the command line and from a connector's command", async () => {
    const bundle: Bundle = { project: extension(), assets: new Map() };
    const direct = await exportProject(bundle, { formats: ["json"] }, seeing);
    const written: Files[] = [];
    const host: Host = {
      version: "0",
      open: async () => bundle,
      current: () => bundle,
      save: async () => {},
      write: async (_, files) => (written.push(files), [...files.keys()]),
      raster: () => seeing,
    };
    await run(parseArgs(["export", "x.markup", "--format", "json", "--out", "o"]), host);
    await run({ name: "export", formats: ["json"], out: "o" }, host);
    expect(written).toHaveLength(2);
    for (const files of written) expect(decode(files, "markup.json")).toEqual(decode(direct.files, "markup.json"));
    expect(decode(direct.files, "markup.json").views[0].drawings[0].computed).not.toBeNull();
  });
});
