/** Which strokes were drawn as one thing. */

import { bounds, comesNear } from "../ink/geometry.ts";
import { type Canvas, newId, type Note, type Stroke } from "./model.ts";

/** Longest pause inside a drawing, in milliseconds. */
const PAUSE = 4000;
/** How near a stroke has to come: a share of the canvas width, or of the extent of drawing and stroke together. */
const NEAR = 0.016;
const NEAR_EXTENT = 0.13;

const began = (s: Stroke) => Date.parse(s.time);
const ended = (s: Stroke) => began(s) + s.points[s.points.length - 1];

/**
 * The drawing a new stroke belongs to: the last one on its canvas if it goes on with it, or one of
 * its own, named after the stroke. Asked once, when the pen lifts, so that drawing something later
 * never changes what came before.
 */
export function drawingFor(c: Canvas, s: Stroke): string {
  const last = c.strokes.at(-1);
  if (!last || last.layer !== s.layer || last.author !== s.author) return s.id;
  const drawing = c.strokes.filter((x) => x.drawing === last.drawing);
  // Ink dated after this stroke comes from another machine's clock. A time that can't be read never joins.
  const goesOn = began(s) >= began(last) && began(s) - Math.max(...drawing.map(ended)) <= PAUSE;
  if (!goesOn) return s.id;
  const all = [...drawing, s].map((x) => bounds(x.points));
  const side = (i: 0 | 1) => Math.max(...all.map((b) => b[i + 2])) - Math.min(...all.map((b) => b[i]));
  const reach = Math.max(c.size[0] * NEAR, Math.max(side(0), side(1)) * NEAR_EXTENT);
  return drawing.some((x) => comesNear(x.points, s.points, reach)) ? last.drawing : s.id;
}

/**
 * The canvas with every stroke's drawing worked out afresh, in the order they were drawn. Files keep
 * strokes by layer, so the order comes from their times, and from their ids where those are equal:
 * two copies of a project have to agree.
 */
export function assignDrawings(c: Canvas): Canvas {
  const order = [...c.strokes].sort((a, b) => began(a) - began(b) || (a.id < b.id ? -1 : 1));
  const done: Stroke[] = [];
  const found = new Map<Stroke, string>();
  for (const s of order) {
    const drawing = drawingFor({ ...c, strokes: done }, s);
    found.set(s, drawing);
    done.push({ ...s, drawing });
  }
  return { ...c, strokes: c.strokes.map((s) => ({ ...s, drawing: found.get(s)! })) };
}

/** An id for part of a drawing that becomes one of its own. Every other drawing is named after a stroke. */
export const splitOffId = () => newId("d");
export const isSplitOff = (drawing: string) => drawing.startsWith("d-");

/** The drawing a note is about. Null when it is about the view, or when that drawing has no ink left. */
export const drawingOf = (c: Canvas, n: Note): string | null =>
  c.strokes.some((s) => s.drawing === n.drawing) ? n.drawing : null;
