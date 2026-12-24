/** Bring a reviewer's copy of a project back into this one. */

import { isPiece, when } from "./changes.ts";
import type { Bundle } from "./format.ts";
import type { Canvas, Note, Slide, Stroke } from "./model.ts";

/** What strokes and notes have in common. */
type Ink = Pick<Stroke, "id" | "layer" | "changed"> & Pick<Note, "drawing">;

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
 * The slides of a copy that still belong to their drawing once its canvas has `ink`. Nothing stored says
 * which strokes a distance was given to, so where that is in doubt the slide goes. A join may have
 * brought the distance, or brought strokes later, and shows as a change to the strokes it brought:
 * - When a stroke changed since the distance was set ends up in another drawing, it may have been for that one.
 * - When any other stroke does, one that was there when the distance was set has to be left: older than
 *   the distance, and not changed since.
 * - When none does, what is in the drawing has to be some of what this copy had there.
 */
function own(copy: Canvas, ink: Stroke[]): Slide[] {
  if (!copy.slides.length) return [];
  const known = new Map(copy.strokes.map((s) => [s.id, s]));
  const moves = ink.map((s) => ({ to: s.drawing, was: known.get(s.id) ?? copy.strokes.find((x) => isPiece(s, x)) }));
  return copy.slides.filter(({ id, time }) => {
    const since = (s: Stroke) => !!s.changed && when(s.changed) >= when(time);
    const has = moves.filter((m) => m.to === id);
    if (!has.length) return true;
    const stayed = has.flatMap(({ was }) => (was?.drawing === id ? [was] : []));
    const left = moves.flatMap(({ to, was }) => (to !== id && was?.drawing === id ? [was] : []));
    if (!left.length) return stayed.length > 0 || (copy.strokes.some((s) => s.drawing === id) && !has.some((m) => m.was));
    return !left.some(since) && stayed.some((s) => !since(s) && when(s.time) < when(time));
  });
}

export interface Merged {
  bundle: Bundle;
  strokes: number;
  notes: number;
  canvases: number;
}

/**
 * Adds everything new and keeps deletions from either side. Of a stroke or note that both sides have it
 * takes the one changed last, and of anything else both sides have, the later copy's.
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
   * The stroke or note that was changed last, or else the later copy's. On a layer that the other copy
   * deleted without knowing it had this, it stays where that copy had it.
   */
  const latest = <T extends Ink>(x: T, y: T): T => {
    const d = when(y.changed) - when(x.changed);
    const [won, lost] = (d ? d > 0 : newer) ? [y, x] : [x, y];
    return kept.has(won.layer) || !kept.has(lost.layer) ? won : { ...won, layer: lost.layer };
  };
  /**
   * Keeps a drawing and its notes on one layer: that of its stroke changed last, or else the later copy's.
   * A stroke that one copy moved counts even if the other deleted it, since pieces of it may be left.
   * What is left then takes its time, as nothing else says when that was, and an older copy would undo the move.
   */
  const together = (x: Canvas, y: Canvas): Pick<Canvas, "strokes" | "notes"> => {
    const strokes = union(x.strokes, y.strokes, latest);
    const notes = union(x.notes, y.notes, latest);
    const last = new Set(later(x, y).strokes.map((s) => s.id));
    const order = strokes
      .filter((s) => kept.has(s.layer))
      .sort((s, t) => when(s.changed) - when(t.changed) || +last.has(s.id) - +last.has(t.id) || (s.id < t.id ? -1 : 1));
    const by = new Map(order.map((s) => [s.drawing, s]));
    const disputed = new Set([...x.strokes, ...y.strokes].filter((s) => by.get(s.drawing)?.layer !== s.layer).map((s) => s.drawing));
    const settled = inked(
      strokes.map((s) => {
        const to = by.get(s.drawing);
        if (!to || !disputed.has(s.drawing)) return s;
        const dated = removed.has(to.id) && when(to.changed) > when(s.changed);
        return { ...s, layer: to.layer, ...(dated && { changed: to.changed }) };
      }),
    );
    const on = new Map(settled.map((s) => [s.drawing, s.layer]));
    return { strokes: settled, notes: inked(notes.map((n) => ({ ...n, layer: on.get(n.drawing ?? "") ?? n.layer }))) };
  };
  const canvases = alive(
    union(a.canvases, b.canvases, (x, y): Canvas => {
      const ink = together(x, y);
      return {
        ...later(x, y),
        ...ink,
        review: (y.review.at ?? "") > (x.review.at ?? "") ? y.review : x.review,
        slides: union(own(x, ink.strokes), own(y, ink.strokes), (s, t) => (t.time > s.time ? t : s)),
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
  return {
    bundle: { project, assets: new Map([...theirs.assets, ...ours.assets]) },
    canvases: canvases.filter((c) => !before.has(c.id)).length,
    strokes: canvases.reduce((n, c) => n + c.strokes.filter((s) => !before.has(s.id)).length, 0),
    notes: canvases.reduce((n, c) => n + c.notes.filter((t) => !before.has(t.id)).length, 0),
  };
}
