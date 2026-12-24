/** Notes: how their words break, where they show, and what they are about. */

import { distanceTo } from "../ink/geometry.ts";
import { type Canvas, type Layer, type Note, type Project, type Vec2, visibleLayers } from "./model.ts";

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
