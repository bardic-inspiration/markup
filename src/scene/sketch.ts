/**
 * The sketch wireframe: visible edges of the model, joined into long lines and drawn with
 * the same ink as the markups. Lineweights follow drafting practice: heaviest where the
 * model ends and space begins, then where one part stands in front of another, then folds.
 * Shade is hatched.
 */

import { axes, dot, heightAtTarget, sub } from "../core/camera.ts";
import type { Pose, Vec2, Vec3 } from "../core/model.ts";
import { handPath, seeded } from "../ink/hand.ts";
import type { Edges } from "./mesh.ts";
import type { Survey } from "./stage.ts";

/** SVG path data, in canvas pixels. */
export interface Sketch {
  lines: string;
  hatch: string;
}

/** Canvas pixels between visibility tests along an edge. */
const STEP = 3;
/** Pieces shorter than this are specks. */
const SPECK = 3.5;
/** Edges join into one line when they bend less than this: a little for long edges, more for the short ones that make up curves. */
const BEND = { long: Math.cos((6 * Math.PI) / 180), short: Math.cos((32 * Math.PI) / 180) };
const SHORT = 26;
const WEIGHT = { profile: 2.1, outline: 1.15, crease: 0.8 };
/** A line is a profile where what lies behind it is this much further away. */
const DROP = 1.22;
/** Hatching: pixels between lines and between looks along one, and its lean. */
const HATCH = { gap: 5.2, step: 2, lean: (58 * Math.PI) / 180, weight: 0.62, shortest: 9 };
/** Beyond this many edges only outlines and long creases are drawn. */
const BUSY = 60_000;

interface Piece {
  /** Joint ids at each end, or -1 where the edge was cut by something in front. */
  joints: [number, number];
  ends: [Vec2, Vec2];
  /** 0 to 1. Lines get finer with the parts they describe, so louvers and branches don't fill in. */
  fine: number;
}

/** A view drawn by hand. */
export function sketchView(
  sets: Edges[],
  curves: Float32Array[],
  pose: Pose,
  size: Vec2,
  survey: Survey,
): Sketch {
  const see = viewer(pose, size, survey);
  let lines = "";
  const total = sets.reduce((n, e) => n + e.count, 0);
  const shortest = total > BUSY ? 14 : SPECK;

  for (const e of sets) {
    const [profile, outline, crease]: Piece[][] = [[], [], []];
    for (let i = 0; i < e.count; i++) {
      const o = i * 6;
      const [a, b]: Vec3[] = [
        [e.ends[o], e.ends[o + 1], e.ends[o + 2]],
        [e.ends[o + 3], e.ends[o + 4], e.ends[o + 5]],
      ];
      const v = see.toward(a);
      const n = e.normals;
      const [f, g] = [
        n[o] * v[0] + n[o + 1] * v[1] + n[o + 2] * v[2],
        n[o + 3] * v[0] + n[o + 4] * v[1] + n[o + 5] * v[2],
      ];
      const turns = f * g < 0;
      if (!turns && !e.sharp[i]) continue;
      const joints: [number, number] = [e.joints[i * 2], e.joints[i * 2 + 1]];
      // Facets of a smooth form say nothing about its size.
      see.pieces(a, b, joints, e.sharp[i] ? e.size[i] : Infinity, turns ? outline : crease, profile);
    }
    lines += ink(join(crease), WEIGHT.crease, shortest) + ink(join(outline), WEIGHT.outline, SPECK) + ink(join(profile), WEIGHT.profile, SPECK);
  }
  for (const c of curves) {
    const pieces: Piece[] = [];
    for (let i = 0; i < c.length; i += 6) {
      // Consecutive segments of a curve share an end, so number the ends by position in the list.
      const chained = i >= 6 && [0, 1, 2].every((k) => c[i + k] === c[i - 3 + k]);
      const first = chained ? i / 6 : i / 6 + 0.5;
      see.pieces([c[i], c[i + 1], c[i + 2]], [c[i + 3], c[i + 4], c[i + 5]], [first, i / 6 + 1], Infinity, pieces, pieces);
    }
    lines += ink(join(pieces), WEIGHT.crease, SPECK);
  }
  return { lines, hatch: hatch(size, survey) };
}

function viewer(pose: Pose, size: Vec2, depth: Survey) {
  const { right, up, forward } = axes(pose);
  const persp = pose.projection === "perspective";
  const h = persp ? Math.tan((pose.fov_deg * Math.PI) / 360) : pose.height / 2;
  const near = heightAtTarget(pose) * 1e-4;
  const back: Vec3 = [-forward[0], -forward[1], -forward[2]];
  const k = depth.width / size[0];
  const bias = persp ? 0.0012 : 0;
  const flat = persp ? 0 : pose.height * 0.0012;

  const eye = (p: Vec3): Vec3 => {
    const v = sub(p, pose.position);
    return [dot(v, right), dot(v, up), dot(v, forward)];
  };
  const screen = (e: Vec3): Vec2 => {
    const w = persp ? e[2] : 1;
    return [
      ((e[0] / (h * pose.aspect * w) - pose.shift[0] + 1) * size[0]) / 2,
      ((1 - e[1] / (h * w) + pose.shift[1]) * size[1]) / 2,
    ];
  };
  /** Whether anything clearly nearer covers a point. Looks around it, since an edge sits on its own surface's rim. */
  const clear = (x: number, y: number, z: number) => {
    const [px, py] = [Math.round(x * k - 0.5), Math.round((size[1] - y) * k - 0.5)];
    if (px < 0 || py < 0 || px >= depth.width || py >= depth.height) return true;
    const limit = z * (1 - bias) - flat;
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const [cx, cy] = [Math.min(depth.width - 1, Math.max(0, px + i)), Math.min(depth.height - 1, Math.max(0, py + j))];
        if (depth.depth[cy * depth.width + cx] >= limit) return true;
      }
    }
    return false;
  };

  const beyond = (x: number, y: number) => {
    const [px, py] = [Math.round(x * k - 0.5), Math.round((size[1] - y) * k - 0.5)];
    return px < 0 || py < 0 || px >= depth.width || py >= depth.height ? 0 : depth.depth[py * depth.width + px];
  };

  return {
    /** Direction from a point to the eye. */
    toward: (p: Vec3): Vec3 => (persp ? sub(pose.position, p) : back),

    /** The visible stretches of an edge. Those with a drop behind them go to `profile`. */
    pieces(a: Vec3, b: Vec3, joints: [number, number], wide: number, out: Piece[], profile: Piece[]) {
      let [p, q] = [eye(a), eye(b)];
      const [ja, jb] = joints;
      let [cutA, cutB] = [false, false];
      if (persp) {
        if (p[2] < near && q[2] < near) return;
        const mid = (u: Vec3, v: Vec3): Vec3 => {
          const t = (near - u[2]) / (v[2] - u[2]);
          return [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t, near];
        };
        if (p[2] < near) [p, cutA] = [mid(p, q), true];
        else if (q[2] < near) [q, cutB] = [mid(q, p), true];
      }
      const [s, e] = [screen(p), screen(q)];
      const margin = 40;
      if (Math.max(s[0], e[0]) < -margin || Math.min(s[0], e[0]) > size[0] + margin) return;
      if (Math.max(s[1], e[1]) < -margin || Math.min(s[1], e[1]) > size[1] + margin) return;
      const l = Math.hypot(e[0] - s[0], e[1] - s[1]);
      const steps = Math.min(800, Math.max(1, Math.round(l / STEP)));
      const at = (t: number): Vec2 => [s[0] + (e[0] - s[0]) * t, s[1] + (e[1] - s[1]) * t];
      // Straight lines stay straight in perspective, but depth along them runs with 1/z.
      const z = (t: number) => (persp ? 1 / ((1 - t) / p[2] + t / q[2]) : p[2] + (q[2] - p[2]) * t);
      const [middle, reach] = [z(0.5), 3];
      const pixels = (wide * size[1]) / (2 * h * (persp ? middle : 1));
      const fine = Math.min(1, 0.4 + pixels / 22);
      const [nx, ny] = [(-(e[1] - s[1]) / (l || 1)) * reach, ((e[0] - s[0]) / (l || 1)) * reach];
      const drops = (t: number) => {
        const [x, y] = at(t);
        const far = Math.max(beyond(x + nx, y + ny), beyond(x - nx, y - ny));
        return persp ? far > z(t) * DROP : far > z(t) + pose.height * 0.12;
      };
      let from = -1;
      for (let i = 0; i <= steps; i++) {
        const t = steps === 1 ? (i ? 0.75 : 0.25) : (i + 0.5) / (steps + 1);
        const [x, y] = at(t);
        const seen = clear(x, y, z(t));
        if (seen && from < 0) from = i;
        if (from >= 0 && (!seen || i === steps)) {
          const to = seen ? i : i - 1;
          const [whole0, whole1] = [from === 0, to === steps];
          (drops((from + to) / 2 / steps) ? profile : out).push({
            fine,
            joints: [whole0 && !cutA ? ja : -1, whole1 && !cutB ? jb : -1],
            ends: [at(whole0 ? 0 : from / steps), at(whole1 ? 1 : to / steps)],
          });
          from = -1;
        }
      }
    },
  };
}

/** Joins pieces end to end where they run on in nearly the same direction. */
function join(pieces: Piece[]): { line: Vec2[]; fine: number }[] {
  const at = new Map<number, number[]>();
  pieces.forEach((p, i) => {
    for (const j of p.joints) if (j >= 0) at.set(j, [...(at.get(j) ?? []), i]);
  });
  const used = new Uint8Array(pieces.length);
  const heading = (a: Vec2, b: Vec2): [number, number, number] => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l, l];
  };
  /** Follow from an end as far as it goes. */
  const grow = (line: Vec2[], joint: number) => {
    for (let j = joint; j >= 0; ) {
      const [a, b] = line.slice(-2);
      const d = heading(a, b);
      let best = -1;
      let straightest = -1;
      for (const i of at.get(j) ?? []) {
        if (used[i]) continue;
        const p = pieces[i];
        const [s, e] = p.joints[0] === j ? p.ends : [p.ends[1], p.ends[0]];
        const h = heading(s, e);
        const c = h[0] * d[0] + h[1] * d[1];
        const limit = h[2] < SHORT && d[2] < SHORT ? BEND.short : BEND.long;
        if (c > limit && c > straightest) [best, straightest] = [i, c];
      }
      if (best < 0) return;
      used[best] = 1;
      const p = pieces[best];
      const flip = p.joints[0] !== j;
      line.push(p.ends[flip ? 0 : 1]);
      j = p.joints[flip ? 0 : 1];
    }
  };
  const lines: { line: Vec2[]; fine: number }[] = [];
  pieces.forEach((p, i) => {
    if (used[i]) return;
    used[i] = 1;
    const line = [...p.ends];
    grow(line, p.joints[1]);
    line.reverse();
    grow(line, p.joints[0]);
    lines.push({ line, fine: p.fine });
  });
  return lines;
}

function ink(lines: { line: Vec2[]; fine: number }[], width: number, shortest: number): string {
  let d = "";
  for (const { line, fine } of lines) {
    let l = 0;
    // Long smooth curves arrive as many tiny edges; keep points a few pixels apart.
    const thin: Vec2[] = [line[0]];
    for (let i = 1; i < line.length; i++) {
      const p = thin[thin.length - 1];
      const gap = Math.hypot(line[i][0] - p[0], line[i][1] - p[1]);
      if (gap > 5 || i === line.length - 1) {
        thin.push(line[i]);
        l += gap;
      }
    }
    if (l < shortest) continue;
    const seed = Math.round(line[0][0] * 7) * 73856093 + Math.round(line[0][1] * 7) * 19349663;
    // Small things get a finer line, so windows and steps don't fill in.
    d += handPath(thin, width * fine * Math.min(1, 0.55 + l / 150), seeded(seed));
  }
  return d;
}

/** Slanting strokes wherever the sun doesn't reach. */
function hatch(size: Vec2, { sun, width, height }: Survey): string {
  const k = width / size[0];
  const [dx, dy] = [Math.cos(HATCH.lean), -Math.sin(HATCH.lean)];
  const shaded = (x: number, y: number) => {
    const [px, py] = [Math.round(x * k - 0.5), Math.round((size[1] - y) * k - 0.5)];
    return px >= 0 && py >= 0 && px < width && py < height && sun[py * width + px] < 0.5;
  };
  let d = "";
  const long = size[1] / -dy;
  const start = -size[1] / Math.tan(HATCH.lean);
  const spread = HATCH.gap / Math.sin(HATCH.lean);
  for (let i = 0; start + i * spread < size[0]; i++) {
    const random = seeded(i * 7919 + 17);
    const x0 = start + (i + (random() - 0.5) * 0.35) * spread;
    let from = -1;
    for (let t = 0; t <= long; t += HATCH.step) {
      const on = t + HATCH.step <= long && shaded(x0 + dx * t, size[1] + dy * t);
      if (on && from < 0) from = t;
      // A hand lifts now and then on a long run.
      if (from >= 0 && (!on || (t - from > 90 && random() < 0.05))) {
        const at = (u: number): Vec2 => [x0 + dx * u, size[1] + dy * u];
        if (t - from > HATCH.shortest) d += handPath([at(from), at(t)], HATCH.weight, random);
        from = -1;
      }
    }
  }
  return d;
}
