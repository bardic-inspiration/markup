/** Finished pictures of canvases, for exports and saved previews. */

import { drawStrokes } from "../canvas/ink.ts";
import { drawNotes, loadNoteFont } from "../canvas/notes.ts";
import type { Raster } from "../core/export/index.ts";
import { type Canvas, isSheet, type Project, type Sheet, type Vec2 } from "../core/model.ts";
import type { SheetPainter } from "./sheets.ts";
import { sketchView } from "./sketch.ts";
import type { Stage } from "./stage.ts";

/** Graphite, for the sketch wireframe. Softer than black markups, and softer still where it hatches. */
const GRAPHITE = { lines: "#3a3c40", hatch: "#a4a6aa" };

export function drawSketch(ctx: CanvasRenderingContext2D, s: { lines: Path2D; hatch: Path2D }) {
  ctx.fillStyle = GRAPHITE.hatch;
  ctx.fill(s.hatch);
  ctx.fillStyle = GRAPHITE.lines;
  ctx.fill(s.lines);
}

/** Output pixels per canvas pixel, before the size limit. */
const EXPORT = 2;
export const PREVIEW = 1;

function sheetUnder(p: Project, c: Canvas): Sheet | null {
  const b = p.bases.find((x) => x.id === c.base);
  return b && isSheet(b) ? b : null;
}

function blank([w, h]: Vec2): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const el = document.createElement("canvas");
  [el.width, el.height] = [w, h];
  return [el, el.getContext("2d")!];
}

const png = (c: HTMLCanvasElement): Promise<Uint8Array> =>
  new Promise((done, fail) =>
    c.toBlob(async (b) => {
      if (b) done(new Uint8Array(await b.arrayBuffer()));
      else fail(new Error("There isn't enough memory to draw this view."));
    }, "image/png"),
  );

/** Pictures of `project` as `stage` shows it. The stage must already hold the project's models and sheets. */
export function makeRaster(project: Project, stage: Stage, painter: SheetPainter, sharpness = EXPORT): Raster {
  const measure = (c: Canvas) => {
    const k = Math.min(sharpness, stage.limit / Math.max(...c.size));
    return { k, output: [Math.round(c.size[0] * k), Math.round(c.size[1] * k)] as Vec2 };
  };

  const under = async (c: Canvas): Promise<HTMLCanvasElement> => {
    const { k, output } = measure(c);
    const sheet = sheetUnder(project, c);
    if (sheet) return painter.paint(sheet, [0, 0, ...c.size], k);
    const [el, ctx] = blank(output);
    const models = stage.modelIds.length > 0;
    const sketch = models && project.display === "sketch";
    const shot = { pose: c.pose, size: c.size, output, zoom: { scale: k, x: 0, y: 0 }, display: project.display };
    stage.finish({ ...shot, models: !sketch, sheets: !models }, (picture) => ctx.drawImage(picture, 0, 0));
    if (sketch) {
      ctx.scale(k, k);
      const { lines, hatch } = sketchView(stage.edges(), stage.curves(), c.pose, c.size, stage.survey(c.pose, c.size));
      drawSketch(ctx, { lines: new Path2D(lines), hatch: new Path2D(hatch) });
    }
    return el;
  };

  // The three pictures of a view share its base, which is the slow part.
  let last: { canvas: Canvas; picture: Promise<HTMLCanvasElement> } | null = null;
  const base = (c: Canvas) => {
    if (last?.canvas !== c) last = { canvas: c, picture: under(c) };
    return last.picture;
  };

  return {
    sight: async (c) => (stage.modelIds.length ? stage.sight(c.pose, c.size) : null),
    base: async (c) => png(await base(c)),
    async ink(c, strokes) {
      const { k, output } = measure(c);
      const [el, ctx] = blank(output);
      ctx.scale(k, k);
      drawStrokes(ctx, strokes);
      return png(el);
    },
    async composite(c, strokes, notes) {
      if (notes.length) await loadNoteFont(notes);
      const { k, output } = measure(c);
      const [el, ctx] = blank(output);
      ctx.drawImage(await base(c), 0, 0, ...output);
      ctx.scale(k, k);
      drawStrokes(ctx, strokes);
      drawNotes(ctx, c.size, notes);
      return png(el);
    },
  };
}
