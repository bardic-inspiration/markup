/** Keeps the places of a project's drawings up to date as it changes, and says which of them show. */

import { setSlide } from "../edit.ts";
import type { Canvas, Project, Stroke, Vec3 } from "../model.ts";
import { type Place, read, type Reading, settle, type Sight } from "./index.ts";

/** Everything a canvas's reading depends on, compared by identity. */
const sourceOf = (c: Canvas, model: number) => [model, c.strokes, c.pose, c.size, c.base];
/** What `settle` looks at besides the readings. */
const rulesOf = (p: Project) => [...p.canvases.map((c) => c.slides), ...p.layers.flatMap((l) => [l.id, l.kind, l.group])];
const same = (a: unknown[] | undefined, b: unknown[]) => a?.length === b.length && b.every((v, i) => v === a[i]);

export class Places {
  /** By drawing, as last settled. A drawing that is missing isn't placed. */
  found: Map<string, Place> = new Map();
  private readings = new Map<string, { source: unknown[]; reading: Reading }>();
  private settled: unknown[] | undefined;
  private sight: (c: Canvas) => Sight;

  constructor(sight: (c: Canvas) => Sight) {
    this.sight = sight;
  }

  /**
   * Does one piece of the work that is due: reads one canvas that changed, or settles once all are
   * read. False when nothing was due. `model` is a number that changes with the models.
   */
  step(p: Project, model: number): boolean {
    for (const id of this.readings.keys()) if (!p.canvases.some((c) => c.id === id)) this.readings.delete(id);
    for (const c of p.canvases) {
      const source = sourceOf(c, model);
      if (same(this.readings.get(c.id)?.source, source)) continue;
      this.readings.set(c.id, { source, reading: read(p, c, this.sight(c)) });
      return true;
    }
    const readings = p.canvases.map((c) => this.readings.get(c.id)!.reading);
    const all = [...readings, ...rulesOf(p)];
    if (same(this.settled, all)) return false;
    this.settled = all;
    this.found = settle(p, readings);
    return true;
  }

  /** Does all the work that is due at once. */
  finish(p: Project, model: number): void {
    while (this.step(p, model));
  }

  /** Whether a canvas, as last read, can place anything. */
  canPlace(canvas: string): boolean {
    return !!this.readings.get(canvas)?.reading.seen;
  }

  /**
   * What would be placed with a drawing this far away, or where Markup works it out to be when
   * `distance` is null. Reads no canvas, so it needs `finish` first.
   */
  tried(p: Project, canvas: string, drawing: string, distance: number | null): Map<string, Place> {
    // Of two slides the later counts, so this one is dated now.
    const slid = setSlide(p, canvas, { id: drawing, distance, author: "", time: new Date().toISOString() });
    return settle(slid, p.canvases.map((c) => this.readings.get(c.id)!.reading));
  }
}

/** A stroke in the world. */
export interface PlacedStroke {
  id: string;
  color: string;
  points: Vec3[];
}

/** The placed ink on layers that show, but for one canvas's own. */
export function placedInk(p: Project, places: Map<string, Place>, except: string | null): PlacedStroke[] {
  const visible = new Set(p.layers.filter((l) => l.visible).map((l) => l.id));
  const shown = new Map<string, Stroke>();
  for (const c of p.canvases) if (c.id !== except) for (const s of c.strokes) if (visible.has(s.layer)) shown.set(s.id, s);
  return [...places.values()].flatMap(({ strokes }) =>
    strokes.flatMap(({ id, points }) => {
      const s = shown.get(id);
      return s ? [{ id, color: s.color, points }] : [];
    }),
  );
}

/** How many of a canvas's drawings on layers that show are placed. */
export function tally(p: Project, places: Map<string, Place>, c: Canvas): { placed: number; all: number } {
  const visible = new Set(p.layers.filter((l) => l.visible).map((l) => l.id));
  const drawings = new Set(c.strokes.filter((s) => visible.has(s.layer)).map((s) => s.drawing));
  return { placed: [...drawings].filter((d) => places.has(d)).length, all: drawings.size };
}
