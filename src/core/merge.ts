/** Bring a reviewer's copy of a project back into this one. */

import { differs, PARTS, pieceShift, when, withPart } from "./changes.ts";
import type { Bundle } from "./format.ts";
import { type Canvas, type Note, type Slide, type Stroke, STRIDE } from "./model.ts";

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

/**
 * The distances of a copy that still hold once its canvas has `ink`. Nothing stored says which strokes a
 * distance was given to, so where strokes left the drawing and that is in doubt, it goes:
 * - When all of them are in one other drawing that this copy knows, the other copy joined the two, and it
 *   goes along.
 * - When some stay, it stays if it is sure to have been for those: one is older than the distance, and
 *   neither that nor any that left was regrouped since. A join may have brought the distance, or brought
 *   strokes later, and shows as a change to the strokes it brought.
 */
function own(copy: Canvas, ink: Stroke[]): Slide[] {
  if (!copy.slides.length) return [];
  const known = new Map(copy.strokes.map((s) => [s.id, s]));
  const moves = ink.map((s) => ({ to: s.drawing, was: known.get(s.id) ?? copy.strokes.find((x) => pieceShift(s, x)) }));
  return copy.slides.flatMap((slide) => {
    const { id, time } = slide;
    const since = (s: Stroke) => !!s.changed?.group && when(s.changed.group) >= when(time);
    const had = moves.filter((m) => m.was?.drawing === id);
    const left = had.filter((m) => m.to !== id);
    if (!left.length) return [slide];
    if (!moves.some((m) => m.to === id)) {
      const [to, ...more] = new Set(left.map((m) => m.to));
      return !more.length && copy.strokes.some((s) => s.drawing === to) ? [{ ...slide, id: to }] : [];
    }
    const sure = had.some((m) => m.to === id && !since(m.was!) && when(m.was!.time) < when(time));
    return sure && !left.some((m) => since(m.was!)) ? [slide] : [];
  });
}

/** One slide for each drawing: the latest. */
function latestSlides(slides: Slide[]): Slide[] {
  const by = new Map<string, Slide>();
  for (const s of slides) if (!(by.get(s.id)?.time! >= s.time)) by.set(s.id, s);
  return [...by.values()];
}

export interface Merged {
  bundle: Bundle;
  /** How much was added. */
  strokes: number;
  notes: number;
  canvases: number;
  /** How many strokes and notes of ours are different now, or gone. */
  changed: number;
}

/**
 * Adds everything new and keeps deletions from either side. Of a stroke or note that both sides have it
 * takes each part from the side that changed that last, and of anything else both sides have, the later
 * copy's.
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
  /**
   * A stroke or note with each part from the side that changed it last, or else from the later copy. On a
   * layer that the other copy deleted without knowing it had this, it stays where that copy had it.
   */
  const latest = <T extends Stroke | Note>(x: T, y: T): T => {
    let t = x;
    for (const part of PARTS) {
      const d = when(y.changed?.[part]) - when(x.changed?.[part]);
      const [won, lost] = (d ? d > 0 : newer) ? [y, x] : [x, y];
      if (won === y && (d || differs(part, x, y))) t = withPart(t, part, y);
      if (part === "group" && !kept.has(won.layer) && kept.has(lost.layer)) t = { ...t, layer: lost.layer };
    }
    return t;
  };
  /**
   * The strokes of `mine`, where what is left of a line that was rubbed out there is merged with that
   * line in `other`: it goes where the line went.
   */
  const pieces = (mine: Canvas, other: Canvas, pick: (piece: Stroke, line: Stroke) => Stroke): Stroke[] => {
    const [here, there] = [mine, other].map((c) => new Set(c.strokes.map((s) => s.id)));
    const rubbed = other.strokes.filter((s) => removed.has(s.id) && !here.has(s.id));
    if (!rubbed.length) return mine.strokes;
    return mine.strokes.map((piece) => {
      if (there.has(piece.id)) return piece;
      for (const line of rubbed) {
        const by = pieceShift(piece, line);
        if (!by) continue;
        const { layer, drawing, changed } = line;
        const points = piece.points.map((v, i) => (i % STRIDE < 2 ? Math.round((v + by[i % STRIDE]) * 100) / 100 : v));
        return pick(piece, { ...piece, layer, drawing, changed, points: by[0] || by[1] ? points : piece.points });
      }
      return piece;
    });
  };
  /** Keeps a drawing and its notes on one layer: that of its stroke regrouped last, or else the later copy's. */
  const together = (x: Canvas, y: Canvas): Pick<Canvas, "strokes" | "notes"> => {
    const strokes = inked(union(pieces(x, y, latest), pieces(y, x, (piece, line) => latest(line, piece)), latest));
    const last = new Set(later(x, y).strokes.map((s) => s.id));
    const time = (s: Stroke) => when(s.changed?.group);
    const order = [...strokes].sort((s, t) => time(s) - time(t) || +last.has(s.id) - +last.has(t.id) || (s.id < t.id ? -1 : 1));
    const on = new Map(order.map((s) => [s.drawing, s.layer]));
    const settle = <T extends Stroke | Note>(t: T): T => ({ ...t, layer: on.get(t.drawing ?? "") ?? t.layer });
    return { strokes: strokes.map(settle), notes: inked(union(x.notes, y.notes, latest).map(settle)) };
  };
  const canvases = alive(
    union(a.canvases, b.canvases, (x, y): Canvas => {
      const ink = together(x, y);
      return {
        ...later(x, y),
        ...ink,
        review: (y.review.at ?? "") > (x.review.at ?? "") ? y.review : x.review,
        slides: latestSlides([...own(x, ink.strokes), ...own(y, ink.strokes)]),
      };
    }),
  ).map((c) => ({ ...c, strokes: inked(c.strokes), notes: inked(c.notes) }));

  const project = {
    ...a,
    name: later(a.name, b.name),
    // As late as either, so that merging a third copy weighs it against the later of the two.
    modified: later(a.modified, b.modified),
    authors: union(a.authors, b.authors, later),
    bases: alive(union(a.bases, b.bases, later)),
    layers,
    canvases,
    removed: [...removed].sort(),
  };
  const now = new Map(canvases.flatMap((c) => [...c.strokes, ...c.notes]).map((t) => [t.id, t]));
  const had = a.canvases.flatMap((c) => [...c.strokes, ...c.notes]);
  return {
    bundle: { project, assets: new Map([...theirs.assets, ...ours.assets]) },
    canvases: canvases.filter((c) => !before.has(c.id)).length,
    strokes: canvases.reduce((n, c) => n + c.strokes.filter((s) => !before.has(s.id)).length, 0),
    notes: canvases.reduce((n, c) => n + c.notes.filter((t) => !before.has(t.id)).length, 0),
    changed: had.filter((t) => !now.has(t.id) || PARTS.some((part) => differs(part, t, now.get(t.id)!))).length,
  };
}
