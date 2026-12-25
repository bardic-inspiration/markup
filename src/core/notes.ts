/** Notes: how their words break, where they show, and what they are about. */

import { distanceTo } from "../ink/geometry.ts";
import { add, mul, ray, toNdc } from "./camera.ts";
import { drawingOf } from "./drawings.ts";
import { type Canvas, type Layer, type Note, type Project, STRIDE, type Vec2, type Vec3, visibleLayers } from "./model.ts";
import type { Place } from "./place/index.ts";

/** Characters in a line of a note. */
const LINE = 32;
/** How near a drawing has to be for a note to be about it: a share of the canvas width. */
const REACH = 0.025;

/**
 * A note's words as the lines every renderer draws. The break is fixed, so nothing has to measure
 * text for a picture, an SVG and the screen to agree.
 */
export function noteLines(text: string): string[] {
  return text.split(/\r?\n/).flatMap((typed) => {
    const lines: string[] = [];
    let line: string[] = [];
    for (const word of typed.split(/\s+/).filter(Boolean)) {
      let rest = [...word];
      if (line.length && line.length + 1 + rest.length <= LINE) {
        line.push(" ", ...rest);
        continue;
      }
      if (line.length) lines.push(line.join(""));
      for (; rest.length > LINE; rest = rest.slice(LINE)) lines.push(rest.slice(0, LINE).join(""));
      line = rest;
    }
    lines.push(line.join(""));
    return lines;
  });
}

export interface NoteLayout {
  lines: string[];
  /** Where each line starts or ends, by `anchor`. */
  x: number;
  anchor: "start" | "end";
  /** Baseline of the first line, and the step to the next. */
  y: number;
  step: number;
  /** About where the words are. The width is a guess from the number of characters. */
  box: [number, number, number, number];
}

/** A character's usual width, and the parts above and below the baseline, as shares of the text size. */
const WIDE = 0.5;
const ABOVE = 0.8;
const BELOW = 0.25;

/** Up and to the right of the pin, or on the side with room. */
export function noteLayout(n: Pick<Note, "at" | "text" | "size">, [width, height]: Vec2): NoteLayout {
  const lines = noteLines(n.text);
  const [x, y] = n.at;
  const gap = n.size * 0.5;
  const step = n.size * 1.25;
  const w = Math.max(...lines.map((l) => [...l].length)) * n.size * WIDE;
  const tall = (lines.length - 1) * step + n.size * (ABOVE + BELOW);
  const left = x + gap + w > width && x > width - x;
  const down = y - gap - tall < 0 && height - y > y;
  const top = down ? y + gap : y - gap - tall;
  const from = left ? x - gap - w : x + gap;
  return {
    lines,
    x: left ? x - gap : x + gap,
    anchor: left ? "end" : "start",
    y: top + n.size * ABOVE,
    step,
    box: [from, top, from + w, top + tall],
  };
}

/** The notes on some layers, bottom to top. */
export const notesOn = (c: Canvas, layers: Layer[]): Note[] => layers.flatMap((l) => c.notes.filter((n) => n.layer === l.id));

/** The notes on visible layers, bottom to top. */
export const shownNotes = (p: Project, c: Canvas): Note[] => notesOn(c, visibleLayers(p));

/**
 * What a note pinned at `at` is about: the nearest visible drawing within reach, on that drawing's
 * layer, or else the view, on the active layer.
 */
export function about(p: Project, c: Canvas, [x, y]: Vec2, active: string): Pick<Note, "drawing" | "layer"> {
  const shown = new Set(visibleLayers(p).map((l) => l.id));
  let found: Pick<Note, "drawing" | "layer"> = { drawing: null, layer: active };
  let near = c.size[0] * REACH;
  for (const s of c.strokes) {
    if (!shown.has(s.layer)) continue;
    const d = distanceTo(s.points, x, y);
    if (d <= near) [near, found] = [d, { drawing: s.drawing, layer: s.layer }];
  }
  return found;
}

/** The note on top whose pin is within `radius` of a point, or else whose words are under it. */
export function noteHit(p: Project, c: Canvas, [x, y]: Vec2, radius: number): { note: Note; part: "pin" | "words" } | null {
  const notes = shownNotes(p, c).reverse();
  const pin = notes.find((n) => Math.hypot(n.at[0] - x, n.at[1] - y) <= radius);
  if (pin) return { note: pin, part: "pin" };
  const words = notes.find((n) => {
    const [x0, y0, x1, y1] = noteLayout(n, c.size).box;
    return x >= x0 && x <= x1 && y >= y0 && y <= y1;
  });
  return words ? { note: words, part: "words" } : null;
}

/** Where a note is in the model. */
export interface Spot {
  note: Note;
  canvas: string;
  /** Beside its placed drawing, on the surface under its pin, or on its canvas's film. */
  on: "drawing" | "surface" | "film";
  at: Vec3;
}

/** The point of a placed drawing's ink that was drawn nearest a pin, or null when none of it is there. */
function inkNear(c: Canvas, place: Place, [x, y]: Vec2): Vec3 | null {
  let found: Vec3 | null = null;
  let near = Infinity;
  for (const { id, points } of place.strokes) {
    const drawn = c.strokes.find((s) => s.id === id)?.points;
    if (!drawn) continue;
    points.forEach((v, i) => {
      const d = Math.hypot(drawn[i * STRIDE] - x, drawn[i * STRIDE + 1] - y);
      if (d < near) [near, found] = [d, v];
    });
  }
  return found;
}

/**
 * Where the notes on visible layers are in the model. `surface` is how far along its view's axis the
 * model is under a canvas pixel, or null where there is none; `film` is how far a canvas's film hangs.
 */
export function noteSpots(
  p: Project,
  places: Map<string, Place>,
  surface: (c: Canvas, at: Vec2, note: Note) => number | null,
  film: (c: Canvas) => number,
): Spot[] {
  return p.canvases.flatMap((c) =>
    shownNotes(p, c).map((note): Spot => {
      const spot = (on: Spot["on"], at: Vec3): Spot => ({ note, canvas: c.id, on, at });
      const drawing = drawingOf(c, note);
      const place = drawing === null ? undefined : places.get(drawing);
      const ink = place && inkNear(c, place, note.at);
      if (ink) return spot("drawing", ink);
      // A sheet is its own surface.
      const depth = c.base === null ? surface(c, note.at, note) : null;
      const { origin, direction } = ray(c.pose, toNdc(c.size, ...note.at));
      return spot(depth === null ? "film" : "surface", add(origin, mul(direction, depth ?? film(c))));
    }),
  );
}

/** A note's words on screen: its pin, and the box they would take beside it. */
export interface Stacked {
  at: Vec2;
  box: NoteLayout["box"];
}

/**
 * How far up or down to move each note's words so that none covers another, or a pin. Words above
 * their pin move up and words below it move down, the ones nearest the bottom of the screen first.
 */
export function stackNotes(items: Stacked[], gap: number): number[] {
  const taken: NoteLayout["box"][] = items.map(({ at: [x, y] }) => [x - gap, y - gap, x + gap, y + gap]);
  const moved = items.map(() => 0);
  const order = items.map((_, i) => i).sort((a, b) => items[b].at[1] - items[a].at[1] || items[a].at[0] - items[b].at[0]);
  for (const i of order) {
    const { at, box } = items[i];
    const [x0, y0, x1, y1] = box;
    const up = y0 < at[1];
    let dy = 0;
    // Each step clears one box for good, so this ends.
    for (;;) {
      const hit = taken.find((t) => x0 < t[2] && t[0] < x1 && y0 + dy < t[3] && t[1] < y1 + dy);
      if (!hit) break;
      dy = up ? hit[1] - gap - y1 : hit[3] + gap - y0;
    }
    moved[i] = dy;
    taken.push([x0, y0 + dy, x1, y1 + dy]);
  }
  return moved;
}
