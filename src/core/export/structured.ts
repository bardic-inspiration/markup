/** The structured export: `markup.json` and the files it points to. For agents and scripts. */

import { projectionMatrix, viewMatrix } from "../camera.ts";
import { drawingOf } from "../drawings.ts";
import { inkBounds } from "../edit.ts";
import { canvasFile, type Files, FORMAT, schema, stringify, text, validate } from "../format.ts";
import { type Canvas, type Pose, type Project, SCHEMA } from "../model.ts";
import { notesOn } from "../notes.ts";
import { fileNames, inkOf, type Selection, withSuffix } from "./select.ts";
import type { Raster } from "./index.ts";

const tidy = (m: number[]) => m.map((v) => Number(v.toFixed(9)) + 0);

const camera = (p: Pose) => ({
  ...p,
  view_matrix: tidy(viewMatrix(p)),
  projection_matrix: tidy(projectionMatrix(p, 0.1, 10000)),
});

export async function toStructured(p: Project, sel: Selection, raster: Raster): Promise<Files> {
  const files: Files = new Map();
  const names = fileNames(sel.canvases);
  const only = new Set(sel.layers.map((l) => l.id));
  const views = [];
  for (const c of sel.canvases) {
    const name = names.get(c.id)!;
    const base_image = `images/${name}.base.png`;
    files.set(base_image, await raster.base(c));
    const images = [];
    for (const v of sel.variants) {
      const image = `images/${withSuffix(name, v)}.png`;
      const ink = `images/${withSuffix(name, v)}.ink.png`;
      const strokes = inkOf(p, c, v);
      files.set(image, await raster.composite(c, strokes, notesOn(c, v.layers)));
      files.set(ink, await raster.ink(c, strokes));
      images.push({ layers: v.layers.map((l) => l.id), image, ink });
    }
    const strokes = `canvases/${name}.json`;
    const chosen: Canvas = { ...c, strokes: c.strokes.filter((s) => only.has(s.layer)), notes: c.notes.filter((n) => only.has(n.layer)) };
    files.set(strokes, text(`${stringify(canvasFile(chosen, [...only]))}\n`));
    views.push({
      id: c.id,
      name: c.name,
      caption: c.caption,
      base: c.base,
      size: c.size,
      camera: camera(c.pose),
      host: c.host,
      review: c.review,
      base_image,
      images,
      strokes,
    });
  }

  const index = {
    schema: SCHEMA,
    format: "FORMAT.md",
    project: { id: p.id, name: p.name, units: p.units, up_axis: p.up_axis, source: p.source },
    layers: sel.layers,
    authors: p.authors,
    bases: p.bases,
    views,
    markups: sel.layers
      .map((l) => ({
        layer: l.id,
        views: sel.canvases.flatMap((c) => {
          const strokes = c.strokes.filter((s) => s.layer === l.id);
          const notes = c.notes.filter((n) => n.layer === l.id).map((n) => ({ id: n.id, text: n.text, drawing: drawingOf(c, n) }));
          return strokes.length || notes.length
            ? [{ view: c.id, strokes: strokes.length, bounds: inkBounds(strokes), notes }]
            : [];
        }),
      }))
      .filter((m) => m.views.length),
  };
  validate("export", index, "markup.json");
  files.set("markup.json", text(`${stringify(index)}\n`));
  files.set("markup.schema.json", text(`${JSON.stringify(schema, null, 2)}\n`));
  files.set("FORMAT.md", text(FORMAT));
  return files;
}
