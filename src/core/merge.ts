/** Bring a reviewer's copy of a project back into this one. */

import type { Bundle } from "./format.ts";
import type { Canvas } from "./model.ts";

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

  const before = new Set(a.canvases.flatMap((c) => [c.id, ...c.strokes.map((s) => s.id)]));
  const layers = alive(union(a.layers, b.layers, (x, y) => ({ ...later(x, y), visible: x.visible })));
  const kept = new Set(layers.map((l) => l.id));
  const canvases = alive(
    union(a.canvases, b.canvases, (x, y): Canvas => ({
      ...later(x, y),
      review: (y.review.at ?? "") > (x.review.at ?? "") ? y.review : x.review,
      strokes: union(x.strokes, y.strokes, later),
    })),
  ).map((c) => ({ ...c, strokes: alive(c.strokes).filter((s) => kept.has(s.layer)) }));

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
  };
}
