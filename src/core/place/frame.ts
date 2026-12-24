/**
 * The space placing works in: the model's own directions are the axes, and its diagonal is 1 long.
 * There, a direction is an index into a point, and a length means the same in any unit.
 */

import { add, axes, dot, fromNdc, length, mix, mul, project, ray, sub, toNdc } from "../camera.ts";
import type { Canvas, Pose, Vec2, Vec3 } from "../model.ts";

export type Axis = 0 | 1 | 2;

/** An edge of the model along one of its directions, with its length. */
export interface Edge {
  a: Vec3;
  b: Vec3;
  l: number;
  k: Axis;
}

export interface Frame {
  /** Edges long enough to draw from. */
  edges: Edge[];
  /** The diagonal of the model's box along its own directions, in project units. */
  size: number;
  /** A point of the world in the frame. */
  into(v: Vec3): Vec3;
  /** A point of the frame in the world. */
  out(v: Vec3): Vec3;
  /** A direction of the world in the frame. */
  turn(v: Vec3): Vec3;
}

/** Shortest edge that counts, as a share of the diagonal. */
const SHORTEST = 1 / 75;
/** Cosine of how far an edge may stray from a direction: 1.8 degrees. */
const ALONG = 0.9995;
/** The level pair has to hold this share of the level edges, by length. */
const HOLDS = 1 / 5;
const BINS = 180;
const QUARTER = Math.PI / 2;

/** How far the strongest right-angled pair of level directions is turned from the world's, in radians. */
function levelTurn(ends: Float32Array): number {
  const bins = Array.from({ length: BINS }, () => ({ l: 0, x: 0, y: 0 }));
  let all = 0;
  for (let i = 0; i < ends.length; i += 6) {
    const [x, y, z] = [ends[i + 3] - ends[i], ends[i + 4] - ends[i + 1], ends[i + 5] - ends[i + 2]];
    const l = Math.hypot(x, y, z);
    if (!l || Math.hypot(x, y) < l * ALONG) continue;
    const angle = Math.atan2(y, x);
    const quarters = angle / QUARTER;
    const bin = bins[Math.floor((quarters - Math.floor(quarters)) * BINS) % BINS];
    // Four times the angle is the same for all four ways a right-angled pair points.
    bin.x += l * Math.cos(4 * angle);
    bin.y += l * Math.sin(4 * angle);
    bin.l += l;
    all += l;
  }
  // Two neighbors, so that a direction on the line between bins isn't split.
  const pairs = bins.map((a, i) => {
    const b = bins[(i + 1) % BINS];
    return { l: a.l + b.l, x: a.x + b.x, y: a.y + b.y };
  });
  const best = pairs.reduce((a, b) => (b.l > a.l ? b : a));
  return all && best.l >= all * HOLDS ? Math.atan2(best.y, best.x) / 4 : 0;
}

function makeFrame(ends: Float32Array): Frame | null {
  const angle = levelTurn(ends);
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const turn = ([x, y, z]: Vec3): Vec3 => [c * x + s * y, c * y - s * x, z];
  // The box along the model's own directions: one along the world's would grow as the model turns.
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < ends.length; i += 3) {
    turn([ends[i], ends[i + 1], ends[i + 2]]).forEach((v, k) => {
      min[k] = Math.min(min[k], v);
      max[k] = Math.max(max[k], v);
    });
  }
  const size = length(sub(max, min));
  if (!(size > 0 && size < Infinity)) return null;
  const into = (v: Vec3) => mul(turn(v), 1 / size);
  const out = ([x, y, z]: Vec3): Vec3 => [(c * x - s * y) * size, (s * x + c * y) * size, z * size];

  const edges: Edge[] = [];
  for (let i = 0; i < ends.length; i += 6) {
    const [a, b] = [into([ends[i], ends[i + 1], ends[i + 2]]), into([ends[i + 3], ends[i + 4], ends[i + 5]])];
    const d = sub(b, a);
    const l = length(d);
    if (l < SHORTEST) continue;
    const k = d.findIndex((v) => Math.abs(v) > l * ALONG);
    if (k >= 0) edges.push({ a, b, l, k: k as Axis });
  }
  return { edges, size, into, out, turn };
}

const frames = new WeakMap<Float32Array, Frame | null>();

/** The frame of a model's edges, worked out once per array. Null when there are none. */
export function frameOf(ends: Float32Array): Frame | null {
  let f = frames.get(ends);
  if (f === undefined) frames.set(ends, (f = makeFrame(ends)));
  return f;
}

/** Width every canvas is scaled to, so that a distance in pixels means the same on all of them. */
export const WIDTH = 1600;

/**
 * A canvas in the frame, `WIDTH` pixels wide. In perspective every sight line starts at the eye. In a
 * parallel view they start side by side and never meet, and a depth can be negative: such a view also
 * shows what is behind its eye.
 */
export interface View {
  parallel: boolean;
  /** Pixels here per pixel of the canvas. */
  zoom: number;
  /** Height here. */
  height: number;
  /** Where the eye is, and the way the view axis points. */
  eye: Vec3;
  forward: Vec3;
  /** Pixel and depth of a point, or null when it is behind the eye. */
  see(v: Vec3): Vec3 | null;
  /** Along the sight line of a pixel, one unit deep. */
  toward(x: number, y: number): Vec3;
  /** The point at a pixel and depth. */
  at(x: number, y: number, depth: number): Vec3;
  /** Whether something at this depth can be seen. */
  shows(depth: number): boolean;
  /** Depth part of the way along a segment, as drawn on the canvas. */
  depthAlong(a: number, b: number, t: number): number;
  /**
   * How far apart two depths are. A drawing keeps its shape when all its depths move by the same step:
   * a factor in perspective, given as its logarithm, and a length in a parallel view.
   */
  step(from: number, to: number): number;
  /** The depth one step away. */
  moved(depth: number, step: number): number;
}

export function viewOf(c: Canvas, f: Frame): View {
  const zoom = WIDTH / c.size[0];
  const size: Vec2 = [WIDTH, c.size[1] * zoom];
  const pose: Pose = {
    ...c.pose,
    ...(c.pose.projection === "parallel" && { height: c.pose.height / f.size }),
    position: f.into(c.pose.position),
    target: f.into(c.pose.target),
    up: f.turn(c.pose.up),
  };
  const { forward } = axes(pose);
  const parallel = pose.projection === "parallel";
  const sight = (x: number, y: number) => ray(pose, toNdc(size, x, y));
  return {
    parallel,
    zoom,
    height: size[1],
    eye: pose.position,
    forward,
    see(v) {
      const n = project(pose, v);
      return n && [...fromNdc(size, n), dot(sub(v, pose.position), forward)];
    },
    toward: (x, y) => sight(x, y).direction,
    at(x, y, depth) {
      const { origin, direction } = sight(x, y);
      return add(origin, mul(direction, depth));
    },
    shows: (depth) => Number.isFinite(depth) && (parallel || depth > 0),
    depthAlong: (a, b, t) => (parallel ? mix(a, b, t) : 1 / ((1 - t) / a + t / b)),
    step: (from, to) => (parallel ? to - from : Math.log(to / from)),
    moved: (depth, step) => (parallel ? depth + step : depth * Math.exp(step)),
  };
}
