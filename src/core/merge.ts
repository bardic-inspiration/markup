/** Bring a reviewer's copy of a project back into this one. */

import type { Bundle } from "./format.ts";
import { isSplitOff } from "./drawings.ts";
import type { Canvas, Note, Slide, Stroke } from "./model.ts";

/** Union by id. Where both have an item, `pick` decides. Order: ours, then what they added. */
function union<T extends { id: string }>(ours: T[], theirs: T[], pick: (a: T, b: T) => T): T[] {
  const other = new Map(theirs.map((t) => [t.id, t]));
  const mine = new Set(ours.map((t) => t.id));
  return [
    ...ours.map((t) => {
      const o = other.get(t.id);
      return o ? pick(t, o) : t;
    }),
    ...theirs.filter((t) => !mine.has(t.id)),
  ];
}

export interface Merged {
  bundle: Bundle;
  strokes: number;
  notes: number;
  canvases: number;
}

/**
 * Adds everything new, keeps deletions from either side, and takes the later version of
 * anything both sides changed.
 */
export function merge(ours: Bundle, theirs: Bundle): Merged {
  const [a, b] = [ours.project, theirs.project];
  if (a.id !== b.id) throw new Error(`“${b.name}” is a different project, not a copy of “${a.name}”.`);
  const newer = b.modified > a.modified;
  const later = <T>(x: T, y: T) => (newer ? y : x);
  const removed = new Set([...a.removed, ...b.removed]);
  const alive = <T extends { id: string }>(list: T[]) => list.filter((t) => !removed.has(t.id));

  const before = new Set(a.canvases.flatMap((c) => [c.id, ...c.strokes.map((s) => s.id), ...c.notes.map((n) => n.id)]));
  const layers = alive(union(a.layers, b.layers, (x, y) => ({ ...later(x, y), visible: x.visible })));
  const kept = new Set(layers.map((l) => l.id));
  const inked = <T extends { id: string; layer: string }>(list: T[]) => alive(list).filter((t) => kept.has(t.layer));
  /** Keeps a drawing and its notes on one layer, the later copy's, when only that copy moved it. */
  const together = (strokes: Stroke[], notes: Note[], last: Canvas): Pick<Canvas, "strokes" | "notes"> => {
    const on = new Map(last.strokes.filter((s) => kept.has(s.layer)).map((s) => [s.drawing, s.layer]));
    const settle = <T extends { layer: string; drawing: string | null }>(t: T): T => ({ ...t, layer: on.get(t.drawing ?? "") ?? t.layer });
    return { strokes: strokes.map(settle), notes: notes.map(settle) };
  };
  /**
   * The slides of the copy saved earlier that still belong to their drawing. A join made there is undone
   * when the later copy has the strokes apart, and the distance may have come from the drawing joined to it.
   */
  const own = (first: Canvas, last: Canvas): Slide[] => {
    const ink = inked(last.strokes);
    const now = new Map(ink.map((s) => [s.id, s.drawing]));
    const left = new Set(ink.map((s) => s.drawing));
    return first.slides.filter((slide) => {
      // Strokes that are in another drawing now, while this one still has ink of its own.
      const away = first.strokes.flatMap((s) => (s.drawing === slide.id ? (now.get(s.id) ?? []) : [])).filter((d) => d !== slide.id);
      if (!away.length || !left.has(slide.id)) return true;
      // Splitting gives the part a new id and leaves the slide with the rest, so that alone takes nothing away.
      const moved = last.slides.some((s) => s.id !== slide.id && s.time === slide.time && s.distance === slide.distance);
      return !moved && away.every(isSplitOff);
    });
  };
  const canvases = alive(
    union(a.canvases, b.canvases, (x, y): Canvas => ({
      ...later(x, y),
      review: (y.review.at ?? "") > (x.review.at ?? "") ? y.review : x.review,
      ...together(union(x.strokes, y.strokes, later), union(x.notes, y.notes, later), later(x, y)),
      slides: union(newer ? own(x, y) : x.slides, newer ? y.slides : own(y, x), (s, t) => (t.time > s.time ? t : s)),
    })),
  ).map((c) => ({ ...c, strokes: inked(c.strokes), notes: inked(c.notes) }));

  const project = {
    ...a,
    name: later(a.name, b.name),
    authors: union(a.authors, b.authors, later),
    bases: alive(union(a.bases, b.bases, later)),
    layers,
    canvases,
    removed: [...removed].sort(),
  };
  return {
    bundle: { project, assets: new Map([...theirs.assets, ...ours.assets]) },
    canvases: canvases.filter((c) => !before.has(c.id)).length,
    strokes: canvases.reduce((n, c) => n + c.strokes.filter((s) => !before.has(s.id)).length, 0),
    notes: canvases.reduce((n, c) => n + c.notes.filter((t) => !before.has(t.id)).length, 0),
  };
}
