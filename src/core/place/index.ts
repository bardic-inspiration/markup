/** Where drawings are in the model. How it works and where it is wrong: `docs/placement.md`. */

import { add, axes, dot, mul, sub } from "../camera.ts";
import type { Box3 } from "../edit.ts";
import { type Canvas, type Layer, type Project, STRIDE, type Vec2, type Vec3 } from "../model.ts";
import { type Axis, type Frame, frameOf, type View, viewOf } from "./frame.ts";
import { along, gap, type Ink, isLines, isThin, type Option, optionsFor, type Piece, piecesOf, seen } from "./lines.ts";
import { depthOn, facing, type Plane, planeOf } from "./stand.ts";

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
  /** What fixed it: edges of the model, lines placed from other views, the surface under it, or a distance set by hand. */
  how: "edges" | "views" | "ground" | "hand";
  /** 0 to 1. Below 0.3 a drawing isn't placed. */
  support: number;
  /** Every point of every stroke, in the world. */
  strokes: { id: string; points: Vec3[] }[];
  /** The straight lines found, where there are any. */
  lines: { stroke: string; from: Vec3; to: Vec3 }[];
  /** The plane all of it is on, when lines don't give it its shape. */
  plane: Plane | null;
  box: Box3;
}

/** A drawing, before its distance is settled. */
interface Drawing {
  id: string;
  layer: string;
  ink: Ink[];
  /** Its straight lines. None when it isn't made of them. */
  pieces: Piece[];
  /** Where it stands or lies, should its lines not place it. */
  plane: Plane | null;
}

/** What gives a drawing its shape: a plane, or else a depth for each corner of its pieces. */
interface Form {
  plane: Plane | null;
  pieces: [Piece, number[]][];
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

/** The slow part, for one canvas. Keep it until the canvas's ink or pose, or the model, changes. */
export function read(p: Project, c: Canvas, sight: Sight): Reading {
  const frame = c.base === null && p.bases.some((b) => b.kind === "model") ? frameOf(sight.edges) : null;
  if (!frame) return { canvas: c.id, seen: null };
  const view = viewOf(c, frame);
  const groups = new Map<string, Drawing>();
  for (const s of c.strokes) {
    const points: Vec2[] = [];
    for (let i = 0; i < s.points.length; i += STRIDE) points.push([s.points[i] * view.zoom, s.points[i + 1] * view.zoom]);
    const d = groups.get(s.drawing) ?? { id: s.drawing, layer: s.layer, ink: [], pieces: [], plane: null };
    d.ink.push({ id: s.id, points });
    groups.set(s.drawing, d);
  }
  const drawings = [...groups.values()];
  const lined = drawings.filter((d) => isLines(view, d.ink));
  const edges = lined.length ? seen(view, frame.edges) : [];
  const depth = (x: number, y: number) => sight.depth(x / view.zoom, y / view.zoom) / frame.size;
  for (const d of lined)
    d.pieces = piecesOf(view, d.ink).map((piece) => ({ ...piece, options: optionsFor(view, piece, edges, depth) }));
  // One thin line says nothing about what it stands on.
  for (const d of drawings) if (!isThin(d.ink)) d.plane = planeOf(view, depth, d.ink.flatMap((s) => s.points));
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
  /** Its distance was set by hand. */
  hand: boolean;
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
    if (x.hand || (x.pick && x.pick.w >= 1)) return;
    const edges = others[n].filter(held).flatMap((o) => {
      const piece = parts.indexOf(o);
      return o.lines.filter((l) => l.l > 40).map((l) => ({ a: l.a, b: l.b, k: l.k, l: 1 / 8, piece }));
    });
    x.options = [...x.options, ...optionsFor(x.view, x.piece, seen(x.view, edges)).map((o) => ({ ...o, w: o.w * 0.6 }))];
  });
  const before = parts.map((x) => x.pick);
  round();

  // Support starts at the model and spreads from view to view, so that no two drawings hold each other up.
  const sure = new Map<Part, Pick<Place, "how" | "support">>();
  for (const x of parts) {
    if (x.hand) sure.set(x, { how: "hand", support: 1 });
    else if (held(x) && !x.pick!.held) sure.set(x, { how: "edges", support: Math.min(1, x.pick!.w) });
  }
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

/** A drawing in the world, in the shape given. */
function placeOf(frame: Frame, canvas: string, view: View, d: Drawing, form: Form): Omit<Place, "how" | "support"> {
  const drawn = form.pieces.flatMap(([piece, depths]) =>
    piece.lines.map((line) => ({
      ...line,
      a: [...piece.corners[line.i], depths[line.i]] as Vec3,
      b: [...piece.corners[line.j], depths[line.j]] as Vec3,
    })),
  );
  const { plane } = form;
  const world = (x: number, y: number, depth: number) => frame.out(view.at(x, y, depth));
  const strokes = d.ink.map(({ id, points }) => {
    const own = drawn.filter((l) => l.stroke === id);
    return {
      id,
      points: points.map((q, n) => {
        if (plane) return world(...q, depthOn(view, plane, q)!);
        // A point is as deep as its own line there. Ink that isn't part of a line follows the nearest one.
        const off = (l: (typeof drawn)[number]) => (own.length ? Math.max(l.first - n, n - l.last) : gap(q, l.a, l.b));
        const near = (own.length ? own : drawn).reduce((a, b) => (Math.max(0, off(b)) < Math.max(0, off(a)) ? b : a));
        return world(...q, view.depthAlong(near.a[2], near.b[2], along(q, near.a, near.b)));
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
  const normal = plane && frame.out(plane.normal);
  return {
    drawing: d.id,
    canvas,
    strokes,
    lines: drawn.map((l) => ({ stroke: l.stroke, from: world(...l.a), to: world(...l.b) })),
    plane: normal && { point: frame.out(plane.point), normal: mul(normal, 1 / Math.hypot(...normal)) },
    box,
  };
}

/** What all canvases say together, with the drawings in `hand` held in the shape given there. */
function solve(p: Project, readings: Reading[], hand: Map<Drawing, Form>): { places: Map<string, Place>; forms: Map<Drawing, Form> } {
  const parts = readings.flatMap(({ canvas, seen }) =>
    (seen?.drawings ?? []).flatMap((drawing) => {
      const form = hand.get(drawing);
      const pieces = form
        ? form.pieces.map(([piece, depths]) => ({ piece, options: [{ depths, w: 1.5, loose: 1 }] as Option[] }))
        : drawing.pieces.map((piece) => ({ piece, options: piece.options }));
      return pieces.map(({ piece, options }): Part => {
        const part: Part = {
          canvas,
          view: seen!.view,
          drawing,
          piece,
          options,
          pick: options[0] ?? null,
          lines: [],
          shared: 0,
          hand: !!form,
        };
        if (part.pick) part.lines = linesAt(part, part.pick);
        return part;
      });
    }),
  );
  const sure = choose(parts, rivals(p));

  const places = new Map<string, Place>();
  const forms = new Map<Drawing, Form>();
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
      let support = all ? sum / all : 0;
      let how: Place["how"] = placed.some((x) => sure.get(x)!.how === "edges") ? "edges" : "views";
      let form: Form = { plane: null, pieces: placed.map((x) => [x.piece, x.pick!.depths]) };
      const set = hand.get(d);
      if (set) [form, how, support] = [set, "hand", 1];
      else if (support < SURE) {
        if (!d.plane) continue;
        // A surface under a drawing is the least that places one.
        [form, how, support] = [{ plane: d.plane, pieces: [] }, "ground", SURE];
      }
      forms.set(d, form);
      places.set(d.id, { ...placeOf(seen!.frame, canvas, seen!.view, d, form), how, support });
    }
  }
  return { places, forms };
}

/**
 * The shape of a drawing moved along its sight lines until the middle of its box is `distance` along
 * the view axis. In perspective it grows with its distance; in a parallel view it keeps its size.
 * `form` is the one it has without, if it is placed. Null when it can't be moved there.
 */
function moved(c: Canvas, frame: Frame, view: View, d: Drawing, form: Form | undefined, distance: number): Form | null {
  if (!form) {
    // Lines still have their shape, all pieces at one distance. Anything else faces the eye.
    const pieces = d.pieces.map((piece): [Piece, number[]] => {
      const mean = piece.shape.reduce((a, b) => a + b, 0) / piece.shape.length;
      return [piece, piece.shape.map((v) => (view.parallel ? v - mean : v / mean))];
    });
    form = { plane: pieces.length ? null : facing(view), pieces };
  }
  const { box } = placeOf(frame, c.id, view, d, form);
  const middle = mul(add(box.min, box.max), 0.5);
  const from = dot(sub(middle, c.pose.position), axes(c.pose).forward) / frame.size;
  const step = view.step(from, distance / frame.size);
  if (!Number.isFinite(step)) return null;
  const shift = (v: Vec3): Vec3 => {
    const [x, y, depth] = view.see(v)!;
    return view.at(x, y, view.moved(depth, step));
  };
  const { plane } = form;
  return {
    plane: plane && { point: shift(plane.point), normal: plane.normal },
    pieces: form.pieces.map(([piece, depths]) => [piece, depths.map((v) => view.moved(v, step))]),
  };
}

/** The quick part: settles all canvases together. Drawings missing from the map aren't placed. */
export function settle(p: Project, readings: Reading[]): Map<string, Place> {
  const found = solve(p, readings, new Map());
  // A distance set by hand moves the shape found without it, which then holds for the others.
  const hand = new Map<Drawing, Form>();
  for (const { canvas, seen } of readings) {
    const c = p.canvases.find((x) => x.id === canvas);
    if (!c || !seen) continue;
    for (const d of seen.drawings) {
      const [slide] = c.slides.filter((s) => s.id === d.id).sort((a, b) => (a.time > b.time ? -1 : 1));
      if (!slide || slide.distance === null) continue;
      const form = moved(c, seen.frame, seen.view, d, found.forms.get(d), slide.distance);
      if (form) hand.set(d, form);
    }
  }
  return hand.size ? solve(p, readings, hand).places : found.places;
}
