/** Every change to a project, as a function from one project to the next. Nothing is mutated. */

import { bounds, lassoed, rubOut } from "../ink/geometry.ts";
import {
  type Author,
  type Base,
  type Canvas,
  isSheet,
  type Layer,
  type LayerKind,
  type Model,
  newCanvas,
  newId,
  newLayer,
  nextName,
  paperScale,
  type Project,
  type Sheet,
  sheetPose,
  type Stroke,
  STRIDE,
  type Vec2,
  type Vec3,
} from "./model.ts";

export const findCanvas = (p: Project, id: string | null) => p.canvases.find((c) => c.id === id) ?? null;

const patch = <T extends { id: string }>(list: T[], id: string, change: Partial<T> | ((t: T) => T)): T[] =>
  list.map((t) => (t.id !== id ? t : typeof change === "function" ? change(t) : { ...t, ...change }));

export const setCanvas = (p: Project, id: string, change: Partial<Canvas> | ((c: Canvas) => Canvas)): Project => ({
  ...p,
  canvases: patch(p.canvases, id, change),
});

export const addCanvas = (p: Project, c: Canvas): Project => ({ ...p, canvases: [...p.canvases, c] });

export const removeCanvas = (p: Project, id: string): Project => ({
  ...p,
  canvases: p.canvases.filter((c) => c.id !== id),
});

/* Strokes */

export const addStroke = (p: Project, canvas: string, s: Stroke): Project =>
  setCanvas(p, canvas, (c) => ({ ...c, strokes: [...c.strokes, s] }));

/** Rub out within a disc: whole strokes, or only what the disc covers. Hidden layers are left alone. */
export function erase(p: Project, canvas: string, at: Vec2, radius: number, whole: boolean): Project {
  const shown = new Set(p.layers.filter((l) => l.visible).map((l) => l.id));
  let touched = false;
  const strokes = (c: Canvas) =>
    c.strokes.flatMap((s) => {
      if (!shown.has(s.layer)) return [s];
      const left = rubOut(s.points, at[0], at[1], radius + s.width / 2);
      if (!left) return [s];
      touched = true;
      return whole ? [] : left.map((points) => ({ ...s, id: newId("s"), ...restart(s.time, points) }));
    });
  const next = setCanvas(p, canvas, (c) => ({ ...c, strokes: strokes(c) }));
  return touched ? next : p;
}

/** Point times count from the stroke's own start, so a piece starts at its own first point. */
function restart(time: string, points: number[]): Pick<Stroke, "time" | "points"> {
  const t0 = Math.round(points[3]);
  const began = Date.parse(time);
  // A time that can't be read, in a file from elsewhere, stays as it is, and so do its offsets.
  if (!t0 || Number.isNaN(began)) return { time, points };
  return { time: new Date(began + t0).toISOString(), points: points.map((v, i) => (i % STRIDE === 3 ? v - t0 : v)) };
}

/** Ids of visible strokes mostly inside a loop. */
export function lasso(p: Project, c: Canvas, loop: Vec2[]): Set<string> {
  const shown = new Set(p.layers.filter((l) => l.visible).map((l) => l.id));
  return new Set(c.strokes.filter((s) => shown.has(s.layer) && lassoed(loop, s.points)).map((s) => s.id));
}

const setStrokes = (p: Project, canvas: string, ids: Set<string>, change: (s: Stroke) => Stroke[]): Project =>
  setCanvas(p, canvas, (c) => ({ ...c, strokes: c.strokes.flatMap((s) => (ids.has(s.id) ? change(s) : [s])) }));

export const moveStrokes = (p: Project, canvas: string, ids: Set<string>, dx: number, dy: number): Project =>
  setStrokes(p, canvas, ids, (s) => [
    {
      ...s,
      points: s.points.map((v, i) =>
        i % STRIDE === 0 ? Math.round((v + dx) * 100) / 100 : i % STRIDE === 1 ? Math.round((v + dy) * 100) / 100 : v,
      ),
    },
  ]);

export const removeStrokes = (p: Project, canvas: string, ids: Set<string>): Project =>
  setStrokes(p, canvas, ids, () => []);

export const relayerStrokes = (p: Project, canvas: string, ids: Set<string>, layer: string): Project =>
  setStrokes(p, canvas, ids, (s) => [{ ...s, layer }]);

/* Layers */

/** Adds a layer on top. A new option hides its alternatives. */
export function addLayer(p: Project, kind: LayerKind, name?: string): { project: Project; layer: Layer } {
  const count = p.layers.filter((l) => l.kind === kind).length;
  const fallback =
    kind === "option"
      ? `Option ${String.fromCharCode(65 + (count % 26))}`
      : kind === "round"
        ? `Round ${new Date().toLocaleDateString("en-CA")}`
        : `Topic ${count + 1}`;
  const layer = newLayer(name || fallback, kind);
  return { project: showLayer({ ...p, layers: [...p.layers, layer] }, layer.id, true), layer };
}

export const setLayer = (p: Project, id: string, change: Partial<Layer>): Project => ({
  ...p,
  layers: patch(p.layers, id, change),
});

/** Show or hide a layer. Showing an option hides the others in its group. */
export function showLayer(p: Project, id: string, visible: boolean): Project {
  const layer = p.layers.find((l) => l.id === id);
  if (!layer) return p;
  return {
    ...p,
    layers: p.layers.map((l) => {
      if (l.id === id) return { ...l, visible };
      const rival = layer.kind === "option" && l.kind === "option" && l.group === layer.group;
      return visible && rival && l.visible ? { ...l, visible: false } : l;
    }),
  };
}

/** Removes a layer and its ink. The last layer stays. */
export function removeLayer(p: Project, id: string): Project {
  if (p.layers.length < 2) return p;
  return {
    ...p,
    layers: p.layers.filter((l) => l.id !== id),
    canvases: p.canvases.map((c) =>
      c.strokes.some((s) => s.layer === id) ? { ...c, strokes: c.strokes.filter((s) => s.layer !== id) } : c,
    ),
  };
}

/* People */

export function upsertAuthor(p: Project, a: Author): Project {
  const known = p.authors.some((x) => x.id === a.id);
  return { ...p, authors: known ? patch(p.authors, a.id, a) : [...p.authors, a] };
}

/* Bases */

export interface Box3 {
  min: Vec3;
  max: Vec3;
}

const GAP = 0.08;

/** Without blank sheets nobody has drawn on. They make way for whatever is opened next. */
function dropBlanks(p: Project): Project {
  const spare = p.bases.filter((b) => b.kind === "blank" && !p.canvases.some((c) => c.base === b.id && c.strokes.length));
  return spare.reduce((q, b) => removeBase(q, b.id), p);
}

/** Adds sheets in a row, each with its own top-view canvas. */
export function addSheets(p: Project, sheets: Omit<Sheet, "id" | "position">[], around: Box3 | null): Project {
  let next = dropBlanks(p);
  for (const s of sheets) {
    const sheet: Sheet = { ...s, id: newId("sheet"), position: [0, 0, 0] };
    next = { ...next, bases: [...next.bases, sheet] };
    const name = s.kind === "blank" ? nextName(next, "Sheet") : s.name;
    next = addCanvas(next, newCanvas(next, "Sheet", sheet.size, sheetPose(sheet), { base: sheet.id, name }));
  }
  return arrangeSheets(next, around);
}

export function addModel(p: Project, m: Model, around: Box3 | null): Project {
  const next = dropBlanks(p);
  return arrangeSheets({ ...next, bases: [...next.bases, m] }, around);
}

export function removeBase(p: Project, id: string): Project {
  return {
    ...p,
    bases: p.bases.filter((b) => b.id !== id),
    canvases: p.canvases.filter((c) => c.base !== id),
  };
}

export const setBase = (p: Project, id: string, change: Partial<Base>): Project => ({
  ...p,
  bases: patch(p.bases, id, change as Partial<Base>),
});

/**
 * Lays the sheets out in a row. On their own they are at paper size, from the origin.
 * Beside a model they are enlarged and set down in front of it, so both can be seen together.
 */
export function arrangeSheets(p: Project, around: Box3 | null): Project {
  const sheets = p.bases.filter(isSheet);
  if (!sheets.length) return p;
  const longest = Math.max(...sheets.map((s) => Math.max(...s.size) * paperScale(s.kind)));
  const span = around ? Math.max(around.max[0] - around.min[0], around.max[1] - around.min[1]) : 0;
  const enlarge = around ? (span * 0.6) / longest : 1;
  const start: Vec3 = around ? [around.min[0], around.min[1] - span * 0.15, around.min[2]] : [0, 0, 0];

  const placed = new Map<string, Sheet>();
  let x = start[0];
  for (const s of sheets) {
    const scale = paperScale(s.kind) * enlarge;
    const height = s.size[1] * scale;
    placed.set(s.id, { ...s, scale, position: [x, around ? start[1] - height : 0, start[2]] });
    x += s.size[0] * scale + longest * enlarge * GAP;
  }
  return {
    ...p,
    bases: p.bases.map((b) => placed.get(b.id) ?? b),
    canvases: p.canvases.map((c) => (c.base && placed.has(c.base) ? { ...c, pose: sheetPose(placed.get(c.base)!) } : c)),
  };
}

/** The area a canvas's visible ink covers, or null. */
export function inkBounds(strokes: Stroke[]): [number, number, number, number] | null {
  if (!strokes.length) return null;
  const all = strokes.map((s) => bounds(s.points));
  return [
    Math.min(...all.map((b) => b[0])),
    Math.min(...all.map((b) => b[1])),
    Math.max(...all.map((b) => b[2])),
    Math.max(...all.map((b) => b[3])),
  ];
}
