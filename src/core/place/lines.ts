/**
 * Reads the straight lines of one drawing: which direction of the building each runs in, how they
 * meet, and how far away the drawing could be. Pixels are those of a canvas `WIDTH` wide, and
 * lengths are shares of the model's diagonal. The thresholds were tuned on the sketches in
 * `tests/fixtures/sketches`.
 */

import { add, length, mix, sub } from "../camera.ts";
import type { Vec2, Vec3 } from "../model.ts";
import type { Axis, Edge, View } from "./frame.ts";

/** Ink of one stroke, in pixels. */
export interface Ink {
  id: string;
  points: Vec2[];
}

/** An edge as a view sees it: pixel and depth of both ends. */
export interface SeenEdge extends Pick<Edge, "l" | "k"> {
  a: Vec3;
  b: Vec3;
  /** The piece in another view that it was drawn as. None for an edge of the model. */
  piece?: number;
}

/** A straight run of a stroke, between two corners. */
export interface Line {
  stroke: string;
  /** First and last point of the run in its stroke. */
  first: number;
  last: number;
  /** Corners at its ends. */
  i: number;
  j: number;
  /** The direction it runs in. */
  k: Axis;
  /** Drawn length. */
  l: number;
  /** How firmly it holds its corners to that direction. */
  w: number;
}

/** One distance a piece could be at. */
export interface Option {
  /** Depth of each corner. */
  depths: number[];
  /** How well it is supported. */
  w: number;
  /** How many loose ends touch an edge. */
  loose: number;
  /** The pieces in other views whose lines hold it, when it isn't held by the model. */
  held?: number[];
}

/** Lines of one drawing that meet, so one distance places them all. */
export interface Piece {
  corners: Vec2[];
  lines: Line[];
  /** Depth of each corner, with the first at 1, or at 0 in a parallel view. */
  shape: number[];
  options: Option[];
}

/** Nearest an edge may come to the eye. */
const NEAREST = 1 / 375;
/** How far behind the model an edge may be and still show, as a share of its depth, or of the diagonal in a parallel view. */
const SLACK = 0.01;
/** How far a drawn corner may be from the edge it touches, in pixels. */
const REACH = 16;
/** Sine of 6 degrees. A parallel view sees a direction this close to its own end-on, which fixes no depth. */
const END_ON = 0.1;
/** How near two edges in one direction are seen as one, in pixels. */
const ONE = 2;

const flat = (a: Vec2 | Vec3, b: Vec2 | Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** How far along a segment, 0 to 1, a pixel is nearest to it. */
export function along(q: Vec2, a: Vec2 | Vec3, b: Vec2 | Vec3): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const l = dx * dx + dy * dy;
  return l ? Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / l)) : 0;
}

/** Distance on the canvas from a pixel to a segment. */
export function gap(q: Vec2, a: Vec2 | Vec3, b: Vec2 | Vec3): number {
  const t = along(q, a, b);
  return Math.hypot(q[0] - a[0] - t * (b[0] - a[0]), q[1] - a[1] - t * (b[1] - a[1]));
}

/** Whether a depth is far enough from the eye to count. A parallel view has no near side. */
const inFront = (view: View, depth: number) => view.parallel || depth > NEAREST;

/** Splits a path where it strays more than `eps` pixels from straight. Index ranges. */
function runs(p: Vec2[], eps: number): [number, number][] {
  if (p.length < 2) return [];
  const keep = [0];
  const cut = (a: number, b: number) => {
    let [far, at] = [eps, -1];
    for (let i = a + 1; i < b; i++) {
      const g = gap(p[i], p[a], p[b]);
      if (g > far) [far, at] = [g, i];
    }
    if (at < 0) return;
    cut(a, at);
    keep.push(at);
    cut(at, b);
  };
  cut(0, p.length - 1);
  keep.push(p.length - 1);
  return keep.slice(1).map((b, i) => [keep[i], b]);
}

/** Whether a parallel view looks along a direction of the building. */
const endOn = (view: View, k: number) => view.parallel && 1 - view.forward[k] ** 2 < END_ON ** 2;

/** The angle on the canvas between a drawn line and each direction of the building there. */
function angles(view: View, p: Vec2, q: Vec2): number[] {
  const middle = view.at((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, 1);
  const l = flat(p, q);
  return [0, 1, 2].map((k) => {
    if (endOn(view, k)) return Infinity;
    const step: Vec3 = [0, 0, 0];
    // Without perspective a direction looks the same however long the step, so a long one can be measured at any zoom.
    step[k] = view.parallel ? 1 : 1 / 80;
    const [u, v] = [view.see(add(middle, step)), view.see(sub(middle, step))];
    if (!u || !v) return Infinity;
    const seen = flat(u, v);
    // A direction that points at the eye has no angle.
    if (seen < 1) return Infinity;
    const cos = ((u[0] - v[0]) * (q[0] - p[0]) + (u[1] - v[1]) * (q[1] - p[1])) / seen / l;
    return Math.acos(Math.min(1, Math.abs(cos)));
  });
}

/** Whether a drawing is one thin line, however shaky. */
export function isThin(ink: Ink[]): boolean {
  if (ink.length !== 1) return false;
  const p = ink[0].points;
  const [x, y] = [0, 1].map((i) => p.reduce((t, q) => t + q[i], 0) / p.length);
  let [a, b, c] = [0, 0, 0];
  for (const q of p) {
    a += (q[0] - x) ** 2;
    b += (q[0] - x) * (q[1] - y);
    c += (q[1] - y) ** 2;
  }
  const turn = Math.atan2(2 * b, a - c) / 2;
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const extent = (f: (q: Vec2) => number) => {
    const all = p.map(f);
    return all.reduce((m, v) => Math.max(m, v), -Infinity) - all.reduce((m, v) => Math.min(m, v), Infinity);
  };
  return extent((q) => q[1] * cos - q[0] * sin) < extent((q) => q[0] * cos + q[1] * sin) * 0.2;
}

/** Whether a drawing is mostly straight lines along the building's directions. People and trees aren't. */
export function isLines(view: View, ink: Ink[]): boolean {
  if (isThin(ink)) return true;
  let [all, good, turns, bends] = [0, 0, 0, 0];
  for (const { points } of ink) {
    let was: number | null = null;
    for (const [first, last] of runs(points, 6)) {
      const [p, q] = [points[first], points[last]];
      const l = flat(p, q);
      all += l;
      if (l > 18) {
        const way = Math.atan2(q[1] - p[1], q[0] - p[0]);
        if (was !== null) {
          const turn = Math.abs(Math.atan2(Math.sin(way - was), Math.cos(way - was)));
          turns++;
          // A curve turns a little each time, a building by a corner.
          if (turn > 0.2 && turn < 1.05) bends++;
        }
        was = way;
      }
      if (l >= 45 && Math.min(...angles(view, p, q)) < 0.3) good += l;
    }
  }
  return all > 60 && good / all > 0.7 && !(turns > 3 && bends / turns > 0.5);
}

/** Solves a linear system given as rows with the right-hand side last. Null when it has no one answer. */
function solve(rows: number[][]): number[] | null {
  const m = rows.length;
  for (let c = 0; c < m; c++) {
    let top = c;
    for (let r = c + 1; r < m; r++) if (Math.abs(rows[r][c]) > Math.abs(rows[top][c])) top = r;
    [rows[c], rows[top]] = [rows[top], rows[c]];
    if (Math.abs(rows[c][c]) < 1e-14) return null;
    for (let r = 0; r < m; r++) {
      if (r === c) continue;
      const f = rows[r][c] / rows[c][c];
      for (let q = c; q <= m; q++) rows[r][q] -= f * rows[c][q];
    }
  }
  return rows.map((r, c) => r[m] / r[c]);
}

interface Pin {
  depth: number;
  w: number;
}

/**
 * Depths of the corners that disagree least with "each line runs in its direction". Pins hold
 * corners at a depth. Without any, the first corner is at 1, or at 0 in a parallel view.
 */
function solveShape(view: View, corners: Vec2[], lines: Line[], pins?: (Pin | null)[]): number[] | null {
  const n = corners.length;
  const m = corners.map(() => new Array<number>(n).fill(0));
  // Side by side, sight lines start apart, and the depths have to make up for it. From one eye, this stays 0.
  const rest = new Array<number>(n).fill(0);
  const toward = corners.map((p) => view.toward(...p));
  const start = corners.map((p) => view.at(...p, 0));
  for (const { i, j, k, w } of lines) {
    const [a, b] = [toward[i], toward[j]];
    const apart = sub(start[j], start[i]);
    for (let c = 0; c < 3; c++) {
      if (c === k) continue;
      m[i][i] += w * a[c] * a[c];
      m[j][j] += w * b[c] * b[c];
      m[i][j] -= w * a[c] * b[c];
      m[j][i] -= w * a[c] * b[c];
      rest[i] += w * a[c] * apart[c];
      rest[j] -= w * b[c] * apart[c];
    }
  }
  for (let r = 0; r < n; r++) m[r][r] += 1e-9;
  if (pins) {
    return solve(
      m.map((row, r) => {
        const pin = pins[r] ?? { depth: 0, w: 0 };
        return [...row.map((v, c) => (r === c ? v + pin.w : v)), rest[r] + pin.w * pin.depth];
      }),
    );
  }
  const first = view.parallel ? 0 : 1;
  const others = solve(m.slice(1).map((row, r) => [...row.slice(1), rest[r + 1] - row[0] * first]));
  return others && [first, ...others];
}

/** Finds the lines of a drawing, and joins those that meet into pieces. */
export function piecesOf(view: View, ink: Ink[]): Piece[] {
  interface Run extends Omit<Line, "i" | "j" | "w"> {
    ends: [Vec2, Vec2];
    /** How much better its direction fits than the next. */
    lead: number;
  }
  const found: Run[] = [];
  for (const { id, points } of ink) {
    for (const [first, last] of runs(points, 9)) {
      const ends: [Vec2, Vec2] = [points[first], points[last]];
      const l = flat(...ends);
      if (l < 26) continue;
      const off = angles(view, ...ends);
      const [best, next] = [...off].sort((a, b) => a - b);
      if (best < Math.min(0.3, 0.1 + 7 / l))
        found.push({ stroke: id, first, last, ends, l, k: off.indexOf(best) as Axis, lead: next - best });
    }
  }

  // Ends that come together are one corner, at their mean by length. The longest lines go first.
  const corners: { at: Vec2; w: number }[] = [];
  const cornerOf = new Map<Run, [number, number]>();
  for (const run of [...found].sort((a, b) => b.l - a.l)) {
    const pair = run.ends.map((p) => {
      let [near, at] = [19, -1];
      corners.forEach((c, i) => {
        const g = flat(c.at, p);
        if (g <= near) [near, at] = [g, i];
      });
      if (at < 0) at = corners.push({ at: p, w: 0 }) - 1;
      const c = corners[at];
      const w = c.w + run.l;
      corners[at] = { at: [0, 1].map((i) => (c.at[i] * c.w + p[i] * run.l) / w) as Vec2, w };
      return at;
    });
    cornerOf.set(run, pair as [number, number]);
  }

  const root = corners.map((_, i) => i);
  const rootOf = (i: number): number => (root[i] === i ? i : rootOf(root[i]));
  for (const [i, j] of cornerOf.values()) root[rootOf(j)] = rootOf(i);

  const pieces: Piece[] = [];
  for (const r of new Set(corners.map((_, i) => rootOf(i)))) {
    const own = corners.map((_, i) => i).filter((i) => rootOf(i) === r);
    const lines = found.flatMap((run): Line[] => {
      const [i, j] = cornerOf.get(run)!.map((c) => own.indexOf(c));
      if (i < 0 || i === j) return [];
      const { stroke, first, last, k, l, lead } = run;
      const w = (Math.min(1, l / 100) * (lead > 0.12 ? 1 : 0.25)) / Math.max(0.05, (l / 400) ** 2);
      return [{ stroke, first, last, i, j, k, l, w }];
    });
    if (!lines.length) continue;
    const at = own.map((i) => corners[i].at);
    const shape = solveShape(view, at, lines);
    if (shape?.every(view.shows)) pieces.push({ corners: at, lines, shape, options: [] });
  }
  return pieces;
}

/** The edges a view shows, but for those that a parallel view sees end-on. */
export function seen(view: View, edges: (Edge & { piece?: number })[]): SeenEdge[] {
  return edges.flatMap(({ l, k, piece, ...e }) => {
    if (endOn(view, k)) return [];
    const [a, b] = [view.see(e.a), view.see(e.b)];
    return a && b && inFront(view, a[2]) && inFront(view, b[2]) ? [{ a, b, l, k, piece }] : [];
  });
}

/**
 * The distances at which a piece touches what is there, best first. Every corner near an edge votes
 * for one, loose ends most, because people start a line on something. `depth` hides the edges behind
 * the model; without it, all show.
 */
export function optionsFor(
  view: View,
  piece: Piece,
  edges: SeenEdge[],
  depth?: (x: number, y: number) => number,
): Option[] {
  const { corners, lines, shape } = piece;
  interface Vote {
    corner: number;
    free: boolean;
    /** The step that puts the corner on the edge. */
    s: number;
    w: number;
    depth: number;
    piece?: number;
  }
  const votes: Vote[] = [];
  corners.forEach((c, corner) => {
    const mine = lines.filter((l) => l.i === corner || l.j === corner);
    const ways = mine.map((l): Vec2 => {
      const o = corners[l.i === corner ? l.j : l.i];
      const d = flat(o, c) || 1;
      return [(o[0] - c[0]) / d, (o[1] - c[1]) / d];
    });
    const directions = new Set(mine.map((l) => l.k));
    const free = directions.size === 1 && ways.every((w) => w[0] * ways[0][0] + w[1] * ways[0][1] > 0);
    const near = edges.flatMap((e) => {
      const g = gap(c, e.a, e.b);
      if (g > REACH) return [];
      const t = along(c, e.a, e.b);
      return [{ e, g, x: mix(e.a[0], e.b[0], t), y: mix(e.a[1], e.b[1], t), z: view.depthAlong(e.a[2], e.b[2], t) }];
    });
    for (const { e, g, x, y, z } of near) {
      // Without perspective the foot of a wall is seen right behind its top, and only the top shows.
      if (view.parallel && near.some((o) => o.e.k === e.k && o.z < z - 1e-6 && flat([o.x, o.y], [x, y]) < ONE)) continue;
      if (depth) {
        const around = [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]].map(([u, v]) => depth(x + u, y + v));
        const behind = Math.max(...around);
        if (z > (view.parallel ? behind + SLACK : behind * (1 + SLACK) + 1 / 2240)) continue;
      }
      const w = (1 - g / 24) * Math.min(1, 0.15 + e.l * 8) * (directions.has(e.k) ? 1.4 : 1) * (free ? 1 : 0.3);
      votes.push({ corner, free, s: view.step(shape[corner], z), w, depth: z, piece: e.piece });
    }
  });

  // Each vote gathers those that agree with it, one per corner.
  const tallies = votes.map((v) => {
    const best = new Map<number, number>();
    let [sum, all] = [0, 0];
    for (const q of votes) {
      const e = (q.s - v.s) / 0.035;
      if (Math.abs(e) >= 2.5) continue;
      const w = q.w * Math.exp((-e * e) / 2);
      best.set(q.corner, Math.max(best.get(q.corner) ?? 0, w));
      sum += w * q.s;
      all += w;
    }
    return { w: [...best.values()].reduce((a, b) => a + b, 0), s: sum / all };
  });
  const picked: typeof tallies = [];
  for (const t of tallies.sort((a, b) => b.w - a.w))
    if (picked.length < 8 && !picked.some((q) => Math.abs(q.s - t.s) < 0.04)) picked.push(t);

  // Every loose end is pinned to the edge it touches, and the rest follows.
  return picked
    .map((t): Option => {
      const pins = corners.map((_, corner) => {
        let best: { q: number; vote: Vote } | null = null;
        for (const vote of votes) {
          if (vote.corner !== corner || !vote.free || Math.abs(vote.s - t.s) >= 0.2) continue;
          const q = vote.w * Math.exp(-(((vote.s - t.s) / 0.12) ** 2) / 2);
          if (!best || q > best.q) best = { q, vote };
        }
        return best;
      });
      const held = pins.filter((b) => b !== null);
      const solved = held.length
        ? solveShape(view, corners, lines, pins.map((b) => b && { depth: b.vote.depth, w: 40 * b.vote.w }))
        : null;
      const depths = solved?.every((d) => inFront(view, d)) ? solved : shape.map((d) => view.moved(d, t.s));
      const at = corners.map((p, i) => view.at(...p, depths[i]));
      let [off, all] = [0, 0];
      for (const l of lines) {
        const d = sub(at[l.j], at[l.i]);
        off += l.l * Math.sqrt(Math.max(0, 1 - (d[l.k] / (length(d) || 1)) ** 2));
        all += l.l;
      }
      return {
        depths,
        w: (held.reduce((a, b) => a + b.q, 0) || t.w * 0.3) * Math.exp(-off / all / 0.12),
        loose: held.length,
        held: depth ? undefined : held.map((b) => b.vote.piece!),
      };
    })
    .sort((a, b) => b.w - a.w);
}
