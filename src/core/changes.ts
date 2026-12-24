/** What a copy of a project says about how it differs from the last version others may have. */

import { allIds, withRemovals } from "./format.ts";
import type { Note, Project, Stroke } from "./model.ts";

/** A time as a number. One that is absent or can't be read is older than any. */
export const when = (time: string | undefined): number => Date.parse(time ?? "") || 0;

/** Whether a stroke is what rubbing out left of another. Its time says so, as nobody draws two at once. */
export const isPiece = (s: Stroke, of: Stroke): boolean =>
  s.author === of.author && when(s.time) >= when(of.time) && when(s.time) <= when(of.time) + of.points[of.points.length - 1];

/** Whether two versions of a stroke or note say the same, whenever they were changed. */
function same<T extends Stroke | Note>(a: T, b: T): boolean {
  if (a === b) return true;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)] as (keyof T)[]);
  keys.delete("changed");
  return [...keys].every((k) => {
    const [x, y] = [a[k], b[k]];
    return Array.isArray(x) && Array.isArray(y) ? x.length === y.length && x.every((v, i) => v === y[i]) : x === y;
  });
}

/**
 * The project with the time `at` on every stroke and note that differs from `known`, the last version
 * another copy may have, and with what was deleted since in `removed`. It compares and doesn't ask
 * what was done, so every edit counts, and so does undoing one that others may already have.
 */
export function stamp(p: Project, known: Project, at: string): Project {
  const drawn = known.canvases.flatMap((c) => c.strokes);
  const before = new Map([...drawn, ...known.canvases.flatMap((c) => c.notes)].map((t) => [t.id, t]));
  const layers = new Map(drawn.map((s) => [s.drawing, s.layer]));
  const gone = new Set(known.removed);

  const canvases = p.canvases.map((c) => {
    const slides = new Map(c.slides.map((s) => [s.id, s.time]));
    const joined = new Set(c.strokes.filter((s) => (before.get(s.id)?.drawing ?? s.drawing) !== s.drawing).map((s) => s.drawing));
    const settle = <T extends Stroke | Note>(t: T): T => {
      const was = before.get(t.id) as T | undefined;
      if (was && same(was, t)) return was;
      const whole = was ?? ("points" in t ? drawn.find((s) => isPiece(t, s)) : undefined);
      const from = whole ?? { drawing: t.drawing, layer: layers.get(t.drawing ?? "") ?? t.layer };
      const moved = from.drawing !== t.drawing || from.layer !== t.layer;
      // New, unless it was deleted and is back, or changed drawings or layers as part of something. Of
      // new ink in a drawing that was joined to, nothing else says that it may have come with the join.
      if (!was && !gone.has(t.id) && !moved && !joined.has(t.drawing ?? "")) return t;
      // Never older than what it replaces, nor than a distance that a join may have brought along:
      // either can come from a machine whose clock runs ahead.
      const slid = from.drawing !== t.drawing ? when(slides.get(t.drawing ?? "")) : 0;
      return { ...t, changed: new Date(Math.max(when(at), when((was ?? t).changed) + 1, slid)).toISOString() };
    };
    const [strokes, notes] = [c.strokes.map(settle), c.notes.map(settle)];
    const kept = strokes.every((s, i) => s === c.strokes[i]) && notes.every((n, i) => n === c.notes[i]);
    return kept ? c : { ...c, strokes, notes };
  });
  const kept = canvases.every((c, i) => c === p.canvases[i]);
  return withRemovals(kept ? p : { ...p, canvases }, new Set([...known.removed, ...allIds(known)]));
}
