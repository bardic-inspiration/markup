/** Where drawings are in the model. How it works and where it is wrong: `docs/placement.md`. */

import type { Box3 } from "../edit.ts";
import { type Canvas, type Layer, type Project, STRIDE, type Vec2, type Vec3 } from "../model.ts";
import { type Axis, type Frame, frameOf, type View, viewOf } from "./frame.ts";
import { along, depthAlong, gap, type Ink, isLines, type Option, optionsFor, type Piece, piecesOf, seen } from "./lines.ts";

/** What a canvas sees of the model. The scene supplies it; tests compute it. */
export interface Sight {
  /** Sharp edges of all models: six numbers each, world space. The same array for every canvas. */
  edges: Float32Array;
  /** Distance along the view axis to the model at a canvas pixel. Infinity where there is none. */
  depth(x: number, y: number): number;
}

export interface Place {
  drawing: string;
  canvas: string;
  /** What fixed it: edges of the model, or lines placed from other views. */
  how: "edges" | "views";
  /** 0 to 1. Below 0.3 a drawing isn't placed. */
  support: number;
  /** Every point of every stroke, in the world. */
  strokes: { id: string; points: Vec3[] }[];
  /** The straight lines found, where there are any. */
  lines: { stroke: string; from: Vec3; to: Vec3 }[];
  box: Box3;
}

/** A drawing made of straight lines, before its distance is settled. */
interface Drawing {
  id: string;
  layer: string;
  ink: Ink[];
  pieces: Piece[];
}

/** What one canvas says by itself. `settle` doesn't change it. */
export interface Reading {
  canvas: string;
  /** Null when the canvas can't place anything. */
  seen: { frame: Frame; view: View; drawings: Drawing[] } | null;
}

/** Least support that places something. */
const SURE = 0.3;
/** Least agreement with other views that places a piece by itself. */
const AGREES = 0.45;
/** How far apart two lines can be and still agree, as a share of the model's diagonal. */
const APART = 1 / 75;

/** The slow part, for one canvas. Keep it until the canvas's ink or the model changes. */
export function read(p: Project, c: Canvas, sight: Sight): Reading {
  const frame =
    c.base === null && c.pose.projection === "perspective" && p.bases.some((b) => b.kind === "model")
      ? frameOf(sight.edges)
      : null;
  if (!frame) return { canvas: c.id, seen: null };
  const view = viewOf(c, frame);
  const groups = new Map<string, Drawing>();
  for (const s of c.strokes) {
    const points: Vec2[] = [];
    for (let i = 0; i < s.points.length; i += STRIDE) points.push([s.points[i] * view.zoom, s.points[i + 1] * view.zoom]);
    const d = groups.get(s.drawing) ?? { id: s.drawing, layer: s.layer, ink: [], pieces: [] };
    d.ink.push({ id: s.id, points });
    groups.set(s.drawing, d);
  }
  const drawings = [...groups.values()].filter((d) => isLines(view, d.ink));
  const edges = drawings.length ? seen(view, frame.edges) : [];
  const depth = (x: number, y: number) => sight.depth(x / view.zoom, y / view.zoom) / frame.size;
  for (const d of drawings)
    d.pieces = piecesOf(view, d.ink).map((piece) => ({ ...piece, options: optionsFor(piece, edges, depth) }));
  return { canvas: c.id, seen: { frame, view, drawings } };
}

interface SetLine {
  k: Axis;
  l: number;
  a: Vec3;
  b: Vec3;
}

/** A piece while its distance is being settled. */
interface Part {
  canvas: string;
  view: View;
  drawing: Drawing;
  piece: Piece;
  options: Option[];
  pick: Option | null;
  lines: SetLine[];
  /** Agreement with other views, 0 to 1. */
  shared: number;
}

/** A piece's lines at one of its distances. */
function linesAt({ view, piece }: Part, o: Option): SetLine[] {
  const at = piece.corners.map(([x, y], i) => view.at(x, y, o.depths[i]));
  return piece.lines.map(({ i, j, k, l }) => ({ k, l, a: at[i], b: at[j] }));
}

/** How well lines lie along lines of other views, 0 to 1. */
function agreement(lines: SetLine[], others: Part[]): number {
  let [sum, all] = [0, 0];
  for (const l of lines) {
    all += l.l;
    let best = Infinity;
    for (const m of others.flatMap((o) => o.lines)) {
      const k = l.k;
      if (m.k !== k) continue;
      const aside = [0, 1, 2].filter((c) => c !== k).map((c) => (l.a[c] + l.b[c] - m.a[c] - m.b[c]) / 2);
      const from = Math.max(Math.min(l.a[k], l.b[k]), Math.min(m.a[k], m.b[k]));
      const to = Math.min(Math.max(l.a[k], l.b[k]), Math.max(m.a[k], m.b[k]));
      best = Math.min(best, Math.hypot(...aside) + Math.max(0, from - to));
    }
    sum += l.l * Math.exp(-((best / APART) ** 2) / 2);
  }
  return all ? sum / all : 0;
}

/** Two options of one group are never seen together. */
function rivals(p: Project): (a: string, b: string) => boolean {
  const layers = new Map(p.layers.map((l) => [l.id, l]));
  const option = (l?: Layer) => l?.kind === "option";
  return (a, b) => {
    const [x, y] = [layers.get(a), layers.get(b)];
    return a !== b && option(x) && option(y) && x?.group === y?.group;
  };
}

/**
 * Gives each piece the distance that the model and the other views support best. Returns how well
 * each is supported; those that aren't are missing.
 */
function choose(parts: Part[], apart: (a: string, b: string) => boolean): Map<Part, Pick<Place, "how" | "support">> {
  const others = parts.map((x) => parts.filter((y) => y.canvas !== x.canvas && !apart(x.drawing.layer, y.drawing.layer)));
  const held = (x: Part) => !!x.pick && x.pick.w >= SURE && x.pick.loose > 0;
  const standing = (x: Part) => held(x) || x.shared > AGREES;

  const round = () => {
    for (let turn = 0; turn < 3; turn++) {
      let moved = false;
      parts.forEach((x, n) => {
        const near = others[n].filter(standing);
        let best = -Infinity;
        let pick: Option | null = null;
        for (const o of x.options) {
          const g = agreement(linesAt(x, o), near);
          // Weak agreement says nothing, and would pull good answers off.
          const w = Math.min(1.5, o.w) + (g > 0.35 ? 1.6 * g : 0);
          if (w > best) [best, pick] = [w, o];
        }
        if (!pick) return;
        if (pick !== x.pick) moved = true;
        x.pick = pick;
        x.lines = linesAt(x, pick);
        x.shared = agreement(x.lines, near);
      });
      if (!moved) break;
    }
  };
  round();

  // Lines placed from other views are edges to start on, too.
  parts.forEach((x, n) => {
    if (x.pick && x.pick.w >= 1) return;
    const edges = others[n].filter(held).flatMap((o) => {
      const piece = parts.indexOf(o);
      return o.lines.filter((l) => l.l > 40).map((l) => ({ a: l.a, b: l.b, k: l.k, l: 1 / 8, piece }));
    });
    x.options = [...x.options, ...optionsFor(x.piece, seen(x.view, edges)).map((o) => ({ ...o, w: o.w * 0.6 }))];
  });
  const before = parts.map((x) => x.pick);
  round();

  // Support starts at the model and spreads from view to view, so that no two drawings hold each other up.
  const sure = new Map<Part, Pick<Place, "how" | "support">>();
  for (const x of parts) if (held(x) && !x.pick!.held) sure.set(x, { how: "edges", support: Math.min(1, x.pick!.w) });
  for (let size = -1; size !== sure.size; ) {
    size = sure.size;
    parts.forEach((x, n) => {
      if (!x.pick || sure.has(x)) return;
      const shared = agreement(x.lines, others[n].filter((o) => sure.has(o)));
      // The lines it was put on have to be placed, and still where they were.
      const stands = held(x) && x.pick.held?.every((i) => sure.has(parts[i]) && parts[i].pick === before[i]);
      const support = Math.max(stands ? Math.min(1, x.pick.w) : 0, shared > AGREES ? shared : 0);
      if (support) sure.set(x, { how: "views", support });
    });
  }
  return sure;
}

/** A drawing in the world, from those of its pieces that are placed. */
function placeOf(frame: Frame, canvas: string, view: View, d: Drawing, placed: Part[]): Omit<Place, "how" | "support"> {
  const drawn = placed.flatMap(({ piece, pick }) =>
    piece.lines.map((line) => ({
      ...line,
      a: [...piece.corners[line.i], pick!.depths[line.i]] as Vec3,
      b: [...piece.corners[line.j], pick!.depths[line.j]] as Vec3,
    })),
  );
  const world = (x: number, y: number, depth: number) => frame.out(view.at(x, y, depth));
  const strokes = d.ink.map(({ id, points }) => {
    const own = drawn.filter((l) => l.stroke === id);
    return {
      id,
      points: points.map((q, n) => {
        // A point is as deep as its own line there. Ink that isn't part of a line follows the nearest one.
        const off = (l: (typeof drawn)[number]) => (own.length ? Math.max(l.first - n, n - l.last) : gap(q, l.a, l.b));
        const near = (own.length ? own : drawn).reduce((a, b) => (Math.max(0, off(b)) < Math.max(0, off(a)) ? b : a));
        return world(...q, depthAlong(near.a[2], near.b[2], along(q, near.a, near.b)));
      }),
    };
  });
  const box: Box3 = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  for (const v of strokes.flatMap((s) => s.points)) {
    for (const i of [0, 1, 2]) {
      box.min[i] = Math.min(box.min[i], v[i]);
      box.max[i] = Math.max(box.max[i], v[i]);
    }
  }
  return {
    drawing: d.id,
    canvas,
    strokes,
    lines: drawn.map((l) => ({ stroke: l.stroke, from: world(...l.a), to: world(...l.b) })),
    box,
  };
}

/** The quick part: settles all canvases together. Drawings missing from the map aren't placed. */
export function settle(p: Project, readings: Reading[]): Map<string, Place> {
  const parts = readings.flatMap(({ canvas, seen }) =>
    (seen?.drawings ?? []).flatMap((drawing) =>
      drawing.pieces.map((piece): Part => {
        const part: Part = {
          canvas,
          view: seen!.view,
          drawing,
          piece,
          options: piece.options,
          pick: piece.options[0] ?? null,
          lines: [],
          shared: 0,
        };
        if (part.pick) part.lines = linesAt(part, part.pick);
        return part;
      }),
    ),
  );
  const sure = choose(parts, rivals(p));

  const out = new Map<string, Place>();
  for (const { canvas, seen } of readings) {
    for (const d of seen?.drawings ?? []) {
      const own = parts.filter((x) => x.drawing === d);
      const placed = own.filter((x) => sure.has(x));
      // A drawing is supported as its pieces are, by drawn length. One that isn't placed counts as none.
      let [sum, all] = [0, 0];
      for (const x of own) {
        const l = x.piece.lines.reduce((t, line) => t + line.l, 0);
        sum += l * (sure.get(x)?.support ?? 0);
        all += l;
      }
      const support = all ? sum / all : 0;
      if (support < SURE) continue;
      const how = placed.some((x) => sure.get(x)!.how === "edges") ? "edges" : "views";
      out.set(d.id, { ...placeOf(seen!.frame, canvas, seen!.view, d, placed), how, support });
    }
  }
  return out;
}
