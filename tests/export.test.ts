import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { type Host, parseArgs, run } from "../src/core/commands.ts";
import * as edit from "../src/core/edit.ts";
import { nearestAci } from "../src/core/export/dxf.ts";
import { exportProject, FORMATS, type Format } from "../src/core/export/index.ts";
import { apply } from "../src/core/export/annotations.ts";
import { pageMatrix } from "../src/core/export/pdf.ts";
import { note, pdf, PNG, raster, sample, stroke, wave } from "./helpers.ts";

const all = Object.keys(FORMATS) as Format[];
const decode = (b?: Uint8Array) => new TextDecoder().decode(b);

it("writes every format in one go", async () => {
  const { files, warnings } = await exportProject(await sample(), { formats: all }, raster);
  expect(warnings).toEqual([]);
  expect([...files.keys()].sort()).toEqual(
    [
      "FORMAT.md",
      "canvases/plan.json",
      "canvases/view-01.json",
      "images/plan.base.png",
      "images/plan.ink.png",
      "images/plan.png",
      "images/view-01.base.png",
      "images/view-01.ink.png",
      "images/view-01.png",
      "markup.json",
      "markup.schema.json",
      "plan.fdf",
      "plan.dxf",
      "plan.png",
      "plan.svg",
      "site-review.pdf",
      "site-review.review.pdf",
      "view-01.dxf",
      "view-01.png",
      "view-01.svg",
    ].sort(),
  );
});

it("lists notes by layer, then by view, in markup.json", async () => {
  const b = await sample();
  const view = b.project.canvases[1];
  const [line] = view.strokes;
  const [ink] = b.project.layers;
  const words = edit.addLayer(b.project, "topic");
  const hidden = edit.addLayer(words.project, "topic");
  const p = edit.setCanvas(edit.showLayer(hidden.project, hidden.layer.id, false), view.id, {
    notes: [
      note(ink.id, { id: "roof", text: "Roof", drawing: line.id }),
      note(ink.id, { id: "gone", text: "Pier", drawing: "s-erased" }),
      note(words.layer.id, { id: "view", text: "Too tall" }),
      note(hidden.layer.id, { id: "secret" }),
    ],
  });
  const { files } = await exportProject({ ...b, project: p }, { formats: ["json"] }, raster);
  const { markups, schema } = JSON.parse(decode(files.get("markup.json")));
  expect(schema).toBe("markup/0.2");
  expect(markups).toHaveLength(2);
  const there = markups[0].views.find((v: { view: string }) => v.view === view.id);
  expect(there).toMatchObject({ strokes: 2, bounds: expect.any(Array) });
  expect(there.notes).toEqual([
    { id: "roof", text: "Roof", drawing: line.id },
    { id: "gone", text: "Pier", drawing: null },
  ]);
  expect(markups[1].views).toEqual([
    { view: view.id, strokes: 0, bounds: null, notes: [{ id: "view", text: "Too tall", drawing: null }] },
  ]);
  expect(decode(files.get("canvases/view-01.json"))).not.toContain("secret");
});

describe("options", () => {
  it("gives each alternative its own picture and never combines them", async () => {
    const b = await sample();
    const one = edit.addLayer(b.project, "option");
    const two = edit.addLayer(one.project, "option");
    const names = two.project.layers.map((l) => l.name);
    const { files } = await exportProject({ ...b, project: two.project }, { formats: ["png", "json"], layers: names }, raster);
    expect([...files.keys()]).toContain("view-01.option-a.png");
    expect([...files.keys()]).toContain("view-01.option-b.png");
    const index = JSON.parse(decode(files.get("markup.json")));
    for (const i of index.views[0].images) {
      expect(i.layers.filter((l: string) => l === one.layer.id || l === two.layer.id)).toHaveLength(1);
    }
  });
});

describe("pdf", () => {
  it("maps canvas corners onto the visible corners of a rotated, cropped page", () => {
    const crop = { x: 50, y: 20, width: 500, height: 360 };
    expect(apply(pageMatrix(crop, 0, [500, 360]), 0, 0)).toEqual([50, 380]);
    expect(apply(pageMatrix(crop, 90, [360, 500]), 0, 0)).toEqual([50, 20]);
    expect(apply(pageMatrix(crop, 90, [360, 500]), 360, 500)).toEqual([550, 380]);
    expect(apply(pageMatrix(crop, 180, [500, 360]), 0, 0)).toEqual([550, 20]);
    expect(apply(pageMatrix(crop, 270, [360, 500]), 0, 0)).toEqual([550, 380]);
    expect(apply(pageMatrix(crop, -90, [360, 500]), 360, 0)).toEqual([550, 20]);
  });

  it("writes annotations with author, layer, status and appearance", async () => {
    const b = await sample();
    const [sheet, view] = b.project.canvases;
    let p = edit.setCanvas(b.project, view.id, { review: { status: "accepted", by: "Ada", at: "2026-12-23T00:00:00Z" } });
    p = edit.upsertAuthor(p, { id: "a1", name: "Zoë", color: "#000000" });
    p = edit.setCanvas(p, sheet.id, (c) => ({ ...c, strokes: c.strokes.map((s) => ({ ...s, author: "a1" })) }));
    const { files } = await exportProject({ ...b, project: p }, { formats: ["review"] }, raster);
    const doc = await PDFDocument.load(files.get("site-review.review.pdf")!);
    const annots = doc.getPages().map((pg) => pg.node.Annots()!.asArray().map((r) => doc.context.lookup(r, PDFDict)));
    const get = (d: PDFDict, k: string) => d.lookup(PDFName.of(k));
    expect(annots[0].map((a) => String(get(a, "Subtype")))).toEqual(["/Ink"]);
    expect(get(annots[0][0], "T")!.toString()).toContain("FEFF005A006F00EB");
    expect(get(annots[0][0], "AP")).toBeInstanceOf(PDFDict);
    expect(annots[1].map((a) => String(get(a, "Subtype")))).toEqual(["/Ink", "/Text", "/Line", "/Text"]);
    // Ink sits inside its own rectangle, on the page.
    const nums = (a: PDFArray) => a.asArray().map((v) => (v as PDFNumber).asNumber());
    const rect = nums(get(annots[0][0], "Rect") as PDFArray);
    const path = nums((get(annots[0][0], "InkList") as PDFArray).lookup(0, PDFArray));
    expect(path[0]).toBeGreaterThan(rect[0]);
    expect(path[0]).toBeLessThan(rect[2]);
    expect(path[0]).toBeCloseTo(50 + 100, 1);
    expect(path[1]).toBeCloseTo(380 - 100, 1);
  });

  it("joins handwriting into one markup and keeps different pens apart", async () => {
    const b = await sample();
    const [sheet] = b.project.canvases;
    const layer = b.project.layers[0].id;
    const at = (ms: number) => new Date(Date.parse("2027-01-01T00:00:00Z") + ms).toISOString();
    let p = edit.setCanvas(b.project, sheet.id, { strokes: [] });
    for (let i = 0; i < 4; i++) p = edit.addStroke(p, sheet.id, stroke(layer, wave(i * 20, 9, 9), { time: at(i * 700) }));
    p = edit.addStroke(p, sheet.id, stroke(layer, wave(9, 9, 9), { time: at(3500), color: "#000000" }));
    p = edit.addStroke(p, sheet.id, stroke(layer, wave(9, 9, 9), { time: at(60_000), color: "#000000" }));
    const { files } = await exportProject({ ...b, project: p }, { formats: ["fdf"] }, raster);
    expect(decode(files.get("plan.fdf")).match(/\/Subtype \/Ink/g)).toHaveLength(3);
  });

  it("tells the pieces of an erased stroke apart by the pause between them", async () => {
    const b = await sample();
    const [sheet] = b.project.canvases;
    const inkAfterErasing = async (msPerPoint: number) => {
      const line = stroke(b.project.layers[0].id, wave(100, 100));
      line.points = line.points.map((v, i) => (i % 4 === 3 ? (v / 8) * msPerPoint : v));
      const whole = edit.setCanvas(b.project, sheet.id, { strokes: [line] });
      const project = edit.erase(whole, sheet.id, [line.points[60], line.points[61]], 12, false);
      expect(project.canvases[0].strokes).toHaveLength(2);
      const { files } = await exportProject({ ...b, project }, { formats: ["fdf"] }, raster);
      return decode(files.get("plan.fdf")).match(/\/Subtype \/Ink/g)!.length;
    };
    // The rubbed-out part took a few points' time: well over the pause, then well under it.
    expect(await inkAfterErasing(2000)).toBe(2);
    expect(await inkAfterErasing(8)).toBe(1);
  });

  it("marks up rotated originals", async () => {
    const b = await sample();
    const bases = b.project.bases.map((x) => ({ ...x, size: [360, 500] as [number, number] }));
    const canvases = b.project.canvases.map((c, i) => (i ? c : { ...c, size: [360, 500] as [number, number] }));
    const assets = new Map([["bases/plan.pdf", await pdf(90)]]);
    const { files } = await exportProject({ project: { ...b.project, bases, canvases }, assets }, { formats: ["pdf"] }, raster);
    expect((await PDFDocument.load(files.get("site-review.pdf")!)).getPageCount()).toBe(2);
  });
});

describe("dxf", () => {
  it("writes plan markups at true size and perspective ones in pixels", async () => {
    const { files } = await exportProject(await sample(), { formats: ["dxf"] }, raster);
    const xs = (name: string) => {
      const rows = decode(files.get(name)).split("\r\n");
      return rows.flatMap((r, i) => (r === "VERTEX" ? [Number(rows[i + 4])] : []));
    };
    expect(xs("plan.dxf")[0]).toBeCloseTo((100 * 0.0254) / 72, 5);
    expect(xs("view-01.dxf")[0]).toBeCloseTo(300, 5);
  });
  it("matches colors to AutoCAD's", () => {
    expect(nearestAci("#ff0000")).toBe(1);
    expect(nearestAci("#000000")).toBe(7);
    expect(nearestAci("#0000ff")).toBe(5);
  });
});

describe("commands", () => {
  it("reads the command line", () => {
    expect(parseArgs(["export", "a.markup", "--format", "pdf,PNG", "--out=x y", "--view", "View 01"])).toEqual({
      name: "export",
      project: "a.markup",
      formats: ["pdf", "png"],
      out: "x y",
      views: ["View 01"],
      layers: null,
    });
    expect(() => parseArgs(["export", "a", "--format", "gif", "--out", "x"])).toThrow(/Unknown format/);
    expect(() => parseArgs(["export", "a", "--out", "x"])).toThrow(/which formats/);
    expect(() => parseArgs(["export", "a", "--color", "x"])).toThrow(/Unknown option/);
    expect(parseArgs(["export", "--help"])).toEqual({ name: "help" });
  });
  it("runs through the same export", async () => {
    const b = await sample();
    const host = {
      version: "9",
      current: () => b,
      raster: () => raster,
      write: async (dir: string, files: Map<string, unknown>) => [...files.keys()].map((k) => `${dir}/${k}`),
    } as unknown as Host;
    expect(await run({ name: "export", formats: ["svg"], out: "o", views: ["View 01"] }, host)).toEqual({
      lines: ["o/view-01.svg"],
      warnings: [],
    });
    await expect(run({ name: "export", formats: ["svg"], out: "o", views: ["Lobby"] }, host)).rejects.toThrow(/no view called/i);
    await expect(run({ name: "nope" } as never, host)).rejects.toThrow(/Unknown command/);
  });
});

describe("notes", () => {
  /** The sample with a note on the view, one on a hidden layer and one for each of two options. */
  async function noted() {
    const b = await sample();
    const view = b.project.canvases[1];
    const [ink] = b.project.layers;
    const one = edit.addLayer(b.project, "option");
    const two = edit.addLayer(one.project, "option");
    const hidden = edit.addLayer(two.project, "topic");
    const p = edit.setCanvas(edit.showLayer(hidden.project, hidden.layer.id, false), view.id, {
      notes: [
        note(ink.id, { id: "roof", text: 'Roof & <eaves> "low", and longer than one line', at: [100, 200], size: 20 }),
        note(one.layer.id, { id: "a", text: "First" }),
        note(two.layer.id, { id: "b", text: "Second" }),
        note(hidden.layer.id, { id: "secret", text: "Secret" }),
      ],
    });
    // Both options, though only one shows at a time.
    const layers = [ink, one.layer, two.layer].map((l) => l.name);
    return { bundle: { ...b, project: p }, ink, layers, options: [one.layer, two.layer] };
  }

  it("draws each picture's own notes, and none on the ink alone", async () => {
    const { bundle, layers } = await noted();
    const drawn: string[] = [];
    const inks: unknown[][] = [];
    const spy = {
      ...raster,
      ink: async (...args: unknown[]) => (inks.push(args), PNG),
      composite: async (...[c, , notes]: Parameters<typeof raster.composite>) => {
        if (c.id === bundle.project.canvases[1].id) drawn.push(notes.map((n) => n.id).join());
        return PNG;
      },
    };
    await exportProject(bundle, { formats: ["png", "json"], layers }, spy);
    // PNG and images/<view>.png share a picture per option.
    expect(drawn).toEqual(["roof,a", "roof,b"]);
    expect(inks.every((args) => args.length === 2)).toBe(true);
  });

  it("writes them into SVG as text in their layer's group", async () => {
    const { bundle, ink, layers, options } = await noted();
    const { files, warnings } = await exportProject(bundle, { formats: ["svg"], layers }, raster);
    expect(warnings).toEqual([]);
    const svg = decode([...files].find(([k]) => k.startsWith("view-01."))![1]);
    const group = (id: string) => svg.split(`<g id="${id}"`)[1].split("</g>")[0];
    const lines = [...group(ink.id).matchAll(/<tspan[^>]*>([^<]*)<\/tspan>/g)].map((m) => m[1]);
    expect(lines).toEqual(["Roof &#38; &#60;eaves&#62; &#34;low&#34;, and longer", "than one line"]);
    expect(group(ink.id)).toContain("<text ");
    expect(group(options[0].id)).toContain(">First<");
    expect(svg).not.toContain("Second");
    expect(svg).not.toContain("Secret");
  });

  it.each([
    [["pdf", "review", "fdf", "dxf", "png"], "PDF, Review PDF, FDF or DXF"],
    [["dxf", "pdf"], "PDF or DXF"],
    [["fdf"], "FDF"],
  ] as [Format[], string][])("warns once that %j leaves them out", async (formats, named) => {
    const { bundle } = await noted();
    const { warnings } = await exportProject(bundle, { formats }, raster);
    expect(warnings.filter((w) => w.startsWith("Notes"))).toEqual([`Notes aren't in ${named}. PNG, SVG and JSON have them.`]);
  });

  it("doesn't warn when the views exported have none", async () => {
    const { bundle } = await noted();
    const { warnings } = await exportProject(bundle, { formats: ["pdf", "review", "fdf", "dxf"], views: ["plan"] }, raster);
    expect(warnings.filter((w) => w.startsWith("Notes"))).toEqual([]);
  });
});
