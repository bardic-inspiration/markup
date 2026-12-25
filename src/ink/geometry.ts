/** Geometry on stored points: hit-testing, erasing part of a line, and thinning for CAD. */

import { STRIDE, type Vec2 } from "../core/model.ts";

/** Squared distance from a point to segment i of a path. */
function toSegment(pts: number[], i: number, x: number, y: number): number {
  const [ax, ay] = [pts[i], pts[i + 1]];
  const j = Math.min(i + STRIDE, pts.length - STRIDE);
  const [dx, dy] = [pts[j] - ax, pts[j + 1] - ay];
  const l = dx * dx + dy * dy;
  const t = l ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / l)) : 0;
  return (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2;
}

export function hits(points: number[], x: number, y: number, r: number): boolean {
  for (let i = 0; i < points.length; i += STRIDE) if (toSegment(points, i, x, y) <= r * r) return true;
  return false;
}

/** From a point to the nearest part of a path. */
export function distanceTo(points: number[], x: number, y: number): number {
  let best = Infinity;
  for (let i = 0; i < points.length; i += STRIDE) best = Math.min(best, toSegment(points, i, x, y));
  return Math.sqrt(best);
}

export type Box = [number, number, number, number];

export function bounds(points: number[]): Box {
  const b: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < points.length; i += STRIDE) {
    b[0] = Math.min(b[0], points[i]);
    b[1] = Math.min(b[1], points[i + 1]);
    b[2] = Math.max(b[2], points[i]);
    b[3] = Math.max(b[3], points[i + 1]);
  }
  return b;
}

/** Whether two segments cross, given as the starts of their first points. */
function cross(a: number[], i: number, b: number[], j: number): boolean {
  const side = (p: number[], k: number, x: number, y: number) =>
    Math.sign((p[k + STRIDE] - p[k]) * (y - p[k + 1]) - (p[k + STRIDE + 1] - p[k + 1]) * (x - p[k]));
  return (
    side(a, i, b[j], b[j + 1]) * side(a, i, b[j + STRIDE], b[j + STRIDE + 1]) < 0 &&
    side(b, j, a[i], a[i + 1]) * side(b, j, a[i + STRIDE], a[i + STRIDE + 1]) < 0
  );
}

/** Whether two paths cross, or come within `r` of each other. */
export function comesNear(a: number[], b: number[], r: number): boolean {
  const [p, q] = [bounds(a), bounds(b)];
  if (p[0] - r > q[2] || q[0] - r > p[2] || p[1] - r > q[3] || q[1] - r > p[3]) return false;
  // Paths that don't cross are nearest at a point of one of them.
  for (const [from, to, box] of [[a, b, q], [b, a, p]] as const) {
    for (let i = 0; i < from.length; i += STRIDE) {
      const [x, y] = [from[i], from[i + 1]];
      if (x < box[0] - r || x > box[2] + r || y < box[1] - r || y > box[3] + r) continue;
      if (hits(to, x, y, r)) return true;
    }
  }
  for (let i = 0; i + STRIDE < a.length; i += STRIDE)
    for (let j = 0; j + STRIDE < b.length; j += STRIDE) if (cross(a, i, b, j)) return true;
  return false;
}

/** Rub out a disc. Returns the pieces left, or null if the disc missed. */
export function rubOut(points: number[], x: number, y: number, r: number): number[][] | null {
  if (!hits(points, x, y, r)) return null;
  const at = (i: number, t: number) =>
    [0, 1, 2, 3].map((k) => {
      const v = points[i + k] + (points[i + STRIDE + k] - points[i + k]) * t;
      return k === 3 ? Math.round(v) : Math.round(v * 100) / 100;
    });
  const inside = (i: number) => (points[i] - x) ** 2 + (points[i + 1] - y) ** 2 <= r * r;

  const pieces: number[][] = [];
  let piece: number[] = inside(0) ? [] : points.slice(0, STRIDE);
  const close = () => {
    if (piece.length > STRIDE) pieces.push(piece);
    piece = [];
  };
  for (let i = 0; i + STRIDE < points.length; i += STRIDE) {
    // Where this segment crosses the disc's edge.
    const [fx, fy] = [points[i] - x, points[i + 1] - y];
    const [dx, dy] = [points[i + STRIDE] - points[i], points[i + STRIDE + 1] - points[i + 1]];
    const a = dx * dx + dy * dy;
    const b = 2 * (fx * dx + fy * dy);
    const disc = b * b - 4 * a * (fx * fx + fy * fy - r * r);
    if (a > 0 && disc > 0) {
      const q = Math.sqrt(disc);
      const [enter, leave] = [(-b - q) / (2 * a), (-b + q) / (2 * a)];
      if (enter > 0 && enter < 1) {
        piece.push(...at(i, enter));
        close();
      }
      if (leave > 0 && leave < 1) piece = at(i, leave);
    }
    if (!inside(i + STRIDE)) piece.push(...points.slice(i + STRIDE, i + 2 * STRIDE));
  }
  close();
  return pieces;
}

/** Douglas-Peucker: the fewest points that stay within `tolerance` of the line. */
export function simplify(points: number[], tolerance: number): Vec2[] {
  const n = points.length / STRIDE;
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack: Vec2[] = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const chord = [...points.slice(a * STRIDE, a * STRIDE + STRIDE), ...points.slice(b * STRIDE, b * STRIDE + STRIDE)];
    let worst = tolerance * tolerance;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const d = toSegment(chord, 0, points[i * STRIDE], points[i * STRIDE + 1]);
      if (d > worst) [worst, at] = [d, i];
    }
    if (at > 0) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  const out: Vec2[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push([points[i * STRIDE], points[i * STRIDE + 1]]);
  return out;
}

/** Whether a point is inside a closed loop. */
export function within(loop: Vec2[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [[ax, ay], [bx, by]] = [loop[i], loop[j]];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

/** Whether most of a path lies inside a loop. */
export function lassoed(loop: Vec2[], points: number[]): boolean {
  let count = 0;
  for (let i = 0; i < points.length; i += STRIDE) if (within(loop, points[i], points[i + 1])) count++;
  return count * STRIDE > points.length / 2;
}
