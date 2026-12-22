import { PDFDocument } from "pdf-lib";
import type { Raster } from "../src/core/export/index.ts";
import { addSheets, addStroke } from "../src/core/edit.ts";
import type { Bundle } from "../src/core/format.ts";
import { newCanvas, newProject, type Pose, type Project, type Stroke } from "../src/core/model.ts";

export const PNG = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg=="),
  (c) => c.charCodeAt(0),
);

export const raster: Raster = {
  base: async () => PNG,
  ink: async () => PNG,
  composite: async () => PNG,
};

export const persp: Pose = {
  projection: "perspective",
  position: [12.4, -30.1, 1.7],
  target: [10, 0, 4],
  up: [0, 0, 1],
  fov_deg: 50,
  aspect: 1.6,
  shift: [0, 0],
};

let clock = Date.parse("2026-12-22T10:00:00Z");
let count = 0;

export function stroke(layer: string, points: number[][], more: Partial<Stroke> = {}): Stroke {
  clock += 10_000;
  return {
    id: `s-${++count}`,
    layer,
    author: "",
    time: new Date(clock).toISOString(),
    color: "#c8102e",
    width: 3,
    line: "solid",
    straight: false,
    points: points.flatMap(([x, y, p = 0.5], i) => [x, y, p, i * 8]),
    ...more,
  };
}

export const wave = (x: number, y: number, n = 30) =>
  Array.from({ length: n }, (_, i) => [x + i * 6, y + Math.sin(i / 4) * 20, 0.3 + 0.4 * Math.sin(i / 9) ** 2]);

export async function pdf(rotate = 0): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([600, 400]);
  page.setCropBox(50, 20, 500, 360);
  if (rotate) page.node.set((await import("pdf-lib")).PDFName.of("Rotate"), doc.context.obj(rotate));
  page.drawText("Ground floor plan", { x: 80, y: 60, size: 18 });
  page.drawRectangle({ x: 100, y: 100, width: 300, height: 200, borderWidth: 1 });
  return doc.save();
}

/** A project with one PDF page and one perspective view, both marked. */
export async function sample(): Promise<Bundle> {
  let p: Project = newProject("Site review");
  p = addSheets(
    p,
    [{ kind: "pdf", name: "plan", file: "bases/plan.pdf", page: 1, size: [500, 360], scale: 1 }],
    null,
  );
  const view = newCanvas(p, "View", [1440, 900], persp);
  p = { ...p, canvases: [...p.canvases, view] };
  const [layer] = p.layers;
  p = addStroke(p, p.canvases[0].id, stroke(layer.id, wave(100, 100)));
  p = addStroke(p, view.id, stroke(layer.id, wave(300, 400)));
  p = addStroke(p, view.id, stroke(layer.id, [[100, 100], [700, 180]], { straight: true, line: "dashed" }));
  return { project: p, assets: new Map([["bases/plan.pdf", await pdf()]]) };
}
