/** Every change to a project, as a function from one project to the next. Nothing is mutated. */

import { bounds, lassoed, rubOut } from "../ink/geometry.ts";
import { drawingFor, splitOffId } from "./drawings.ts";
import { about } from "./notes.ts";
import {
  type Author,
  type Base,
  type Canvas,
  isEmpty,
  isSheet,
  type Layer,
  type LayerKind,
  type Model,
  newCanvas,
  newId,
  newLayer,
  nextName,
  type Note,
  paperScale,
  type Project,
  type Sheet,
  sheetPose,
  type Slide,
  stacked,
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

/** Drops a canvas nobody has drawn or written on. */
export function dropEmpty(p: Project, id: string): Project {
  const c = findCanvas(p, id);
  return c && isEmpty(c) ? removeCanvas(p, id) : p;
}

/* Strokes */

/** Adds a finished stroke, and settles which drawing it belongs to. */
export const addStroke = (p: Project, canvas: string, s: Stroke): Project =>
  setCanvas(p, canvas, (c) => ({ ...c, strokes: [...c.strokes, { ...s, drawing: drawingFor(c, s) }] }));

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

/** The drawings that `ids` touch, and whether they hold all of each. */
function wholes(c: Canvas, ids: Set<string>): Map<string, boolean> {
  const whole = new Map(c.strokes.filter((s) => ids.has(s.id)).map((s) => [s.drawing, true]));
  for (const s of c.strokes) if (whole.has(s.drawing) && !ids.has(s.id)) whole.set(s.drawing, false);
  return whole;
}

/** The visible stroke on top at a point, or undefined. */
function strokeAt(p: Project, c: Canvas, [x, y]: Vec2, radius: number): Stroke | undefined {
  return stacked(p, c).findLast((s) => rubOut(s.points, x, y, radius + s.width / 2));
}

/**
 * What a tap selects: the drawing under it, or the one line when that drawing was already the
 * selection. Null when there is nothing under it.
 */
export function pick(p: Project, c: Canvas, selected: Set<string>, at: Vec2, radius: number): Set<string> | null {
  const hit = strokeAt(p, c, at, radius);
  if (!hit) return null;
  const drawing = c.strokes.filter((s) => s.drawing === hit.drawing).map((s) => s.id);
  const picked = drawing.length === selected.size && drawing.every((id) => selected.has(id));
  return new Set(picked ? [hit.id] : drawing);
}

/** Moves strokes. Notes go along when the whole of their drawing does. */
export function moveStrokes(p: Project, canvas: string, ids: Set<string>, dx: number, dy: number): Project {
  const by = (v: number, d: number) => Math.round((v + d) * 100) / 100;
  const next = setStrokes(p, canvas, ids, (s) => [
    { ...s, points: s.points.map((v, i) => (i % STRIDE === 0 ? by(v, dx) : i % STRIDE === 1 ? by(v, dy) : v)) },
  ]);
  return setCanvas(next, canvas, (c) => {
    const whole = wholes(c, ids);
    return { ...c, notes: c.notes.map((n) => (whole.get(n.drawing ?? "") ? { ...n, at: [by(n.at[0], dx), by(n.at[1], dy)] } : n)) };
  });
}

/** Removes strokes. Notes about them stay. */
export const removeStrokes = (p: Project, canvas: string, ids: Set<string>): Project =>
  setStrokes(p, canvas, ids, () => []);

/** Moves strokes to another layer. A whole drawing takes its notes along; part of one becomes a drawing of its own. */
export const relayerStrokes = (p: Project, canvas: string, ids: Set<string>, layer: string): Project =>
  setCanvas(p, canvas, (c) => {
    const moving = c.strokes.filter((s) => ids.has(s.id) && s.layer !== layer);
    const whole = wholes(c, new Set(moving.map((s) => s.id)));
    const becomes = new Map([...whole].map(([drawing, all]) => [drawing, all ? drawing : splitOffId()]));
    return {
      ...c,
      strokes: c.strokes.map((s) =>
        ids.has(s.id) && s.layer !== layer ? { ...s, layer, drawing: becomes.get(s.drawing)! } : s,
      ),
      notes: c.notes.map((n) => (whole.get(n.drawing ?? "") ? { ...n, layer } : n)),
    };
  });

/** Whether `ids` are part of one drawing. */
export function canSplit(c: Canvas, ids: Set<string>): boolean {
  const whole = wholes(c, ids);
  return whole.size === 1 && ![...whole.values()][0];
}

/** Gives part of a drawing an id of its own. Notes and the slide stay with the rest. */
export function splitDrawing(p: Project, canvas: string, ids: Set<string>): Project {
  const c = findCanvas(p, canvas);
  if (!c || !canSplit(c, ids)) return p;
  const drawing = splitOffId();
  return setStrokes(p, canvas, ids, (s) => [{ ...s, drawing }]);
}

/** Whether `ids` touch several drawings, all on one layer. */
export function canJoin(c: Canvas, ids: Set<string>): boolean {
  const touched = c.strokes.filter((s) => ids.has(s.id));
  return new Set(touched.map((s) => s.drawing)).size > 1 && new Set(touched.map((s) => s.layer)).size === 1;
}

/**
 * Makes the drawings that `ids` touch into one, with the id of the one begun first. It has all
 * their notes and the latest of their slides.
 */
export function joinDrawings(p: Project, canvas: string, ids: Set<string>): Project {
  const c = findCanvas(p, canvas);
  if (!c || !canJoin(c, ids)) return p;
  const joined = wholes(c, ids);
  // A time that can't be read counts as the latest.
  const began = (s: Stroke) => Date.parse(s.time) || Infinity;
  const [first] = c.strokes
    .filter((s) => joined.has(s.drawing))
    .sort((a, b) => began(a) - began(b) || (a.id < b.id ? -1 : 1));
  const into = first.drawing;
  const [slide] = c.slides.filter((s) => joined.has(s.id)).sort((a, b) => (a.time > b.time ? -1 : 1));
  return setCanvas(p, canvas, {
    strokes: c.strokes.map((s) => (joined.has(s.drawing) ? { ...s, drawing: into } : s)),
    notes: c.notes.map((n) => (joined.has(n.drawing ?? "") ? { ...n, drawing: into } : n)),
    slides: [...c.slides.filter((s) => !joined.has(s.id)), ...(slide ? [{ ...slide, id: into }] : [])],
  });
}

/** The drawing that `ids` are all of, or null. */
export function wholeDrawing(c: Canvas, ids: Set<string>): string | null {
  const [first, ...more] = wholes(c, ids);
  return first && !more.length && first[1] ? first[0] : null;
}

/** Says how far away a drawing is, or with a null distance that it is where Markup works it out to be. */
export const setSlide = (p: Project, canvas: string, slide: Slide): Project =>
  setCanvas(p, canvas, (c) => ({ ...c, slides: [...c.slides.filter((s) => s.id !== slide.id), slide] }));

/* Notes */

const hundredths = (v: number) => Math.round(v * 100) / 100;

/** Adds a note. An empty one isn't kept. */
export function addNote(p: Project, canvas: string, n: Note): Project {
  const text = n.text.trimEnd();
  return text ? setCanvas(p, canvas, (c) => ({ ...c, notes: [...c.notes, { ...n, text }] })) : p;
}

export const removeNote = (p: Project, canvas: string, id: string): Project =>
  setCanvas(p, canvas, (c) => ({ ...c, notes: c.notes.filter((n) => n.id !== id) }));

/** Changes what a note says. Emptied, it goes. */
export function setNote(p: Project, canvas: string, id: string, to: string): Project {
  const note = findCanvas(p, canvas)?.notes.find((n) => n.id === id);
  const text = to.trimEnd();
  if (!note || note.text === text) return p;
  if (!text) return removeNote(p, canvas, id);
  return setCanvas(p, canvas, (c) => ({ ...c, notes: patch(c.notes, id, { text }) }));
}

/** Moves a note's pin, which ties it to whatever it lands beside. `active` is the layer for a note on the view. */
export function moveNote(p: Project, canvas: string, id: string, to: Vec2, active: string): Project {
  const at: Vec2 = [hundredths(to[0]), hundredths(to[1])];
  return setCanvas(p, canvas, (c) => ({ ...c, notes: patch(c.notes, id, { at, ...about(p, c, at, active) }) }));
}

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

/** Removes a layer with its ink and notes. The last layer stays. */
export function removeLayer(p: Project, id: string): Project {
  if (p.layers.length < 2) return p;
  return {
    ...p,
    layers: p.layers.filter((l) => l.id !== id),
    canvases: p.canvases.map((c) =>
      [...c.strokes, ...c.notes].some((t) => t.layer === id)
        ? { ...c, strokes: c.strokes.filter((s) => s.layer !== id), notes: c.notes.filter((n) => n.layer !== id) }
        : c,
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

/** Without blank sheets nobody has drawn or written on. They make way for whatever is opened next. */
function dropBlanks(p: Project): Project {
  const spare = p.bases.filter((b) => b.kind === "blank" && !p.canvases.some((c) => c.base === b.id && !isEmpty(c)));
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
