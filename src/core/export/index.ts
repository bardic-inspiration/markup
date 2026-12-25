/** The one export function. The dialog, the command line and connectors all call it. */

import { type Bundle, type Files, text } from "../format.ts";
import { type Canvas, type Note, type Project, stacked, type Stroke } from "../model.ts";
import { notesOn, shownNotes } from "../notes.ts";
import type { Sight } from "../place/index.ts";
import { toDxf } from "./dxf.ts";
import { toFdf } from "./fdf.ts";
import { toPdf } from "./pdf.ts";
import { fileNames, inkOf, select, slug, withSuffix } from "./select.ts";
import { toStructured } from "./structured.ts";
import { toSvg } from "./svg.ts";

export const FORMATS = {
  png: { name: "PNG", detail: "One image per view" },
  svg: { name: "SVG", detail: "Vector ink over an image" },
  pdf: { name: "PDF", detail: "All views in one file, for print" },
  review: { name: "Review PDF", detail: "Editable markups, for Bluebeam and Acrobat" },
  fdf: { name: "FDF", detail: "Markups only, to import onto the original PDF" },
  dxf: { name: "DXF", detail: "Linework on layers, for CAD" },
  json: { name: "JSON", detail: "Strokes, cameras and images, for agents and scripts" },
} as const;
export type Format = keyof typeof FORMATS;

/** Pictures come from whoever can draw them, as PNG bytes, and so does what a view sees of the model. */
export interface Raster {
  base(c: Canvas): Promise<Uint8Array>;
  ink(c: Canvas, strokes: Stroke[]): Promise<Uint8Array>;
  /** The ink and the notes over the view. */
  composite(c: Canvas, strokes: Stroke[], notes: Note[]): Promise<Uint8Array>;
  /** What a canvas sees of the model, for placing its ink. Null when there is no model. */
  sight(c: Canvas): Promise<Sight | null>;
}

/** The picture of a canvas that is saved with its project: the ink and notes on the layers that show. */
export const preview = (raster: Pick<Raster, "composite">, p: Project, c: Canvas) =>
  raster.composite(c, stacked(p, c), shownNotes(p, c));

export interface ExportRequest {
  formats: Format[];
  /** Ids or names. Everything when left out. */
  views?: string[] | null;
  /** Ids or names. The visible ones when left out. */
  layers?: string[] | null;
}

export interface Exported {
  files: Files;
  warnings: string[];
}

export async function exportProject({ project: p, assets }: Bundle, r: ExportRequest, raster: Raster): Promise<Exported> {
  const sel = select(p, r.views, r.layers);
  if (!sel.canvases.length) throw new Error("There are no views to export yet.");
  if (!sel.layers.length) throw new Error("No layers are visible, so there is no ink to export.");

  // Several formats need the same pictures; draw each once.
  const drawn = new Map<string, Promise<Uint8Array>>();
  const keep = (key: string, draw: () => Promise<Uint8Array>) => {
    if (!drawn.has(key)) drawn.set(key, draw());
    return drawn.get(key)!;
  };
  const once: Raster = {
    base: (c) => keep(`${c.id} base`, () => raster.base(c)),
    ink: (c, strokes) => raster.ink(c, strokes),
    composite: (c, strokes, notes) =>
      keep(`${c.id} ${[...strokes, ...notes].map((x) => x.id).join()}`, () => raster.composite(c, strokes, notes)),
    sight: (c) => raster.sight(c),
  };

  const files: Files = new Map();
  const warnings: string[] = [];
  const names = fileNames(sel.canvases);
  const project = slug(p.name);
  const want = new Set(r.formats);

  for (const c of sel.canvases) {
    for (const v of sel.variants) {
      const name = withSuffix(names.get(c.id)!, v);
      if (want.has("png")) files.set(`${name}.png`, await once.composite(c, inkOf(p, c, v), notesOn(c, v.layers)));
      if (want.has("svg")) files.set(`${name}.svg`, text(toSvg(p, c, v, await once.base(c))));
      if (want.has("dxf")) files.set(`${name}.dxf`, text(toDxf(p, c, v)));
    }
  }
  if (want.has("pdf")) {
    const { bytes, warnings: w } = await toPdf(p, assets, sel, "flat", once.base);
    files.set(`${project}.pdf`, bytes);
    warnings.push(...w);
  }
  if (want.has("review")) {
    const { bytes, warnings: w } = await toPdf(p, assets, sel, "review", once.base);
    files.set(`${project}.review.pdf`, bytes);
    warnings.push(...w);
  }
  if (want.has("fdf")) {
    const { files: f, warnings: w } = await toFdf(p, assets, sel);
    for (const [k, v] of f) files.set(k, v);
    warnings.push(...w);
  }
  if (want.has("json")) for (const [k, v] of await toStructured(p, sel, once)) files.set(k, v);
  const without = (["pdf", "review", "fdf", "dxf"] as const).filter((f) => want.has(f)).map((f) => FORMATS[f].name);
  if (without.length && sel.canvases.some((c) => notesOn(c, sel.layers).length)) {
    const named = without.join(", ").replace(/, ([^,]*)$/, " or $1");
    warnings.push(`Notes aren't in ${named}. PNG, SVG and JSON have them.`);
  }
  return { files, warnings: [...new Set(warnings)] };
}
