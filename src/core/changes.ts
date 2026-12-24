/** What a copy of a project says about how it differs from the last version others may have. */

import { allIds, withRemovals } from "./format.ts";
import { type Changed, type Note, type Project, type Stroke, STRIDE, type Vec2 } from "./model.ts";

/** The parts of a stroke or note that change independently, and the fields that make up each. */
const FIELDS = { place: ["points", "at"], group: ["layer", "drawing"], words: ["text"] } as const;
export type Part = keyof Changed;
export const PARTS = Object.keys(FIELDS) as Part[];

type Item = Stroke | Note;
const fields = (t: Item, part: Part) => FIELDS[part].map((k) => (t as unknown as Record<string, unknown>)[k]);

/** A time as a number. One that is absent or can't be read is older than any. */
export const when = (time: string | undefined): number => Date.parse(time ?? "") || 0;

/** Whether a part differs between two versions of a stroke or note. */
export function differs(part: Part, a: Item, b: Item): boolean {
  const other = fields(b, part);
  return fields(a, part).some((x, i) => {
    const y = other[i];
    if (x === y) return false;
    return Array.isArray(x) && Array.isArray(y) ? x.length !== y.length || x.some((v, k) => v !== y[k]) : x !== y;
  });
}

/** A stroke or note with one part, and the time of that, from another version of it. */
export function withPart<T extends Item>(t: T, part: Part, from: T): T {
  const changed: Changed = { ...t.changed };
  delete changed[part];
  const time = from.changed?.[part];
  const next: T = { ...t, ...Object.fromEntries(FIELDS[part].flatMap((k) => (k in from ? [[k, from[k as keyof T]]] : []))) };
  delete next.changed;
  if (time) changed[part] = time;
  return Object.keys(changed).length ? { ...next, changed } : next;
}

/** Where the pen was `ms` after a stroke began. */
function penAt(points: number[], ms: number): Vec2 {
  const last = points.length - STRIDE;
  let i = 0;
  while (i < last && points[i + 3] < ms) i += STRIDE;
  const j = Math.max(0, i - STRIDE);
  const span = points[i + 3] - points[j + 3];
  const t = span > 0 ? Math.min(1, Math.max(0, (ms - points[j + 3]) / span)) : 1;
  return [points[j] + (points[i] - points[j]) * t, points[j + 1] + (points[i + 1] - points[j + 1]) * t];
}

/**
 * How far `line` lies from where `piece` was when it was rubbed out of it, or null when it wasn't. A
 * piece keeps the moment each of its points was drawn, so the two are compared at the same moments.
 */
export function pieceShift(piece: Stroke, line: Stroke): Vec2 | null {
  if (piece.author !== line.author || piece.color !== line.color) return null;
  const late = when(piece.time) - when(line.time);
  const long = line.points[line.points.length - 1];
  if (!(late >= 0 && late <= long && long > 0)) return null;
  // Rubbing out rounds the moment of a cut, each time it goes over it, and that adds up on a ruled line.
  const slack = Math.max(1, (long / (line.points.length / STRIDE - 1)) * 0.02);
  const apart: { by: Vec2; within: number }[] = [];
  for (let i = 0; i < piece.points.length; i += STRIDE) {
    const ms = late + piece.points[i + 3];
    const [a, b, c] = [ms - slack, ms, ms + slack].map((t) => penAt(line.points, t));
    const within = Math.hypot(b[0] - a[0], b[1] - a[1]) + Math.hypot(c[0] - b[0], c[1] - b[1]) + 0.03;
    apart.push({ by: [b[0] - piece.points[i], b[1] - piece.points[i + 1]], within });
  }
  const fits = (d: Vec2) => apart.every(({ by, within }) => Math.hypot(by[0] - d[0], by[1] - d[1]) <= within);
  const middle = (k: 0 | 1) => apart.map(({ by }) => by[k]).sort((x, y) => x - y)[apart.length >> 1];
  return ([[0, 0], [middle(0), middle(1)]] as Vec2[]).find(fits) ?? null;
}

/** An id for something that was deleted and is back. The same each time, also after more undoing. */
function revived(id: string, gone: Set<string>): string {
  let n = 2;
  while (gone.has(`${id}-${n}`)) n++;
  return `${id}-${n}`;
}

/**
 * The project as another copy may see it, compared with `known`, the last version others may have:
 * - each part of a stroke or note that differs has the time `at`,
 * - what was deleted since is in `removed`,
 * - ink and notes whose deletion others may know of, and that are back, have a new id.
 * It doesn't ask what was done, so every edit counts, and so does undoing one.
 */
export function stamp(p: Project, known: Project, at: string): Project {
  const before = new Map(known.canvases.flatMap((c) => [...c.strokes, ...c.notes]).map((t) => [t.id, t as Item]));
  const here = new Set(p.canvases.flatMap((c) => c.strokes.map((s) => s.id)));
  const rubbed = known.canvases.flatMap((c) => c.strokes.filter((s) => !here.has(s.id)));
  const gone = new Set(known.removed);

  const settle = <T extends Item>(item: T): T => {
    const t = gone.has(item.id) ? { ...item, id: revived(item.id, gone) } : item;
    const was = before.get(t.id) as T | undefined;
    // What rubbing out left of a line counts as that line. What is back counts as changed throughout.
    const back = t !== item && !was;
    const line = !was && !back && "points" in t ? rubbed.find((s) => pieceShift(t, s)) : undefined;
    const from = was ?? line ?? (back ? ({} as T) : undefined);
    if (!from) return t;
    const moved = line && pieceShift(t as Stroke, line)!.some((d) => d !== 0);
    const parts = PARTS.filter((part) => (line && part === "place" ? moved : differs(part, from, t)));
    if (was && !parts.length) return was;
    // Never older than what it replaces, which can come from a machine whose clock runs ahead.
    const time = (part: Part) => new Date(Math.max(when(at), when(from.changed?.[part]) + 1)).toISOString();
    const changed = { ...from.changed, ...Object.fromEntries(parts.map((part) => [part, time(part)])) };
    return Object.keys(changed).length ? { ...t, changed } : t;
  };
  const canvases = p.canvases.map((c) => {
    const [strokes, notes] = [c.strokes.map(settle), c.notes.map(settle)];
    const kept = strokes.every((s, i) => s === c.strokes[i]) && notes.every((n, i) => n === c.notes[i]);
    return kept ? c : { ...c, strokes, notes };
  });
  const kept = canvases.every((c, i) => c === p.canvases[i]);
  return withRemovals(kept ? p : { ...p, canvases }, new Set([...known.removed, ...allIds(known)]));
}
