/**
 * Turns strokes into filled shapes. Every renderer (screen, SVG, PDF, image) fills these
 * outlines, so a line looks the same everywhere.
 */

import { getStroke } from "perfect-freehand";
import { STRIDE, type Stroke } from "../core/model.ts";

export type Outline = [number, number][];
export type Ink = Pick<Stroke, "points" | "width" | "line" | "straight">;

/** How far pressure bends the weight. At 0.5 pressure the stroke is exactly its nominal width. */
const THINNING = 0.62;

const ellipse = (x: number, y: number, r: number): Outline =>
  Array.from({ length: 12 }, (_, i) => {
    const a = (i / 12) * Math.PI * 2;
    return [x + Math.cos(a) * r, y + Math.sin(a) * r];
  });

function penOutline(points: number[], width: number): Outline {
  const input: [number, number, number][] = [];
  for (let i = 0; i < points.length; i += STRIDE) input.push([points[i], points[i + 1], points[i + 2]]);
  return getStroke(input, {
    size: width,
    thinning: THINNING,
    smoothing: 0.4,
    streamline: 0, // Points are smoothed once, when drawn. See pen.ts.
    simulatePressure: false,
    last: true,
  }) as Outline;
}

/** Square-ended bars, one per segment run. Straight work stays crisp. */
function ruledOutline(points: number[], width: number): Outline {
  const n = points.length;
  const [x0, y0, x1, y1] = [points[0], points[1], points[n - STRIDE], points[n - STRIDE + 1]];
  const l = Math.hypot(x1 - x0, y1 - y0) || 1;
  const [nx, ny] = [(-(y1 - y0) / l) * (width / 2), ((x1 - x0) / l) * (width / 2)];
  return [
    [x0 + nx, y0 + ny],
    [x1 + nx, y1 + ny],
    [x1 - nx, y1 - ny],
    [x0 - nx, y0 - ny],
  ];
}

/** Interpolated point at a distance along the path. */
function* walk(points: number[], stops: Iterable<number>): Generator<number[]> {
  let i = 0;
  let start = 0;
  for (const s of stops) {
    for (;;) {
      if (i + STRIDE >= points.length) return;
      const l = Math.hypot(points[i + STRIDE] - points[i], points[i + STRIDE + 1] - points[i + 1]);
      if (start + l >= s) {
        const t = l ? (s - start) / l : 0;
        yield [0, 1, 2, 3].map((k) => points[i + k] + (points[i + STRIDE + k] - points[i + k]) * t);
        break;
      }
      start += l;
      i += STRIDE;
    }
  }
}

export function pathLength(points: number[]): number {
  let l = 0;
  for (let i = STRIDE; i < points.length; i += STRIDE) {
    l += Math.hypot(points[i] - points[i - STRIDE], points[i + 1] - points[i - STRIDE + 1]);
  }
  return l;
}

/** The part of a path between two distances. */
export function slice(points: number[], from: number, to: number): number[] {
  const out: number[] = [];
  let at = 0;
  const [a, b] = walk(points, [from, to]);
  if (a) out.push(...a);
  for (let i = STRIDE; i < points.length; i += STRIDE) {
    at += Math.hypot(points[i] - points[i - STRIDE], points[i + 1] - points[i - STRIDE + 1]);
    if (at > from && at < to) out.push(points[i], points[i + 1], points[i + 2], points[i + 3]);
  }
  out.push(...(b ?? points.slice(-STRIDE)));
  return out;
}

/** Dash and gap lengths in multiples of the lineweight. Shared with the PDF and SVG writers. */
export const DASH = { dashed: [7, 5], dotted: [0, 3] } as const;

export function outlines(s: Ink): Outline[] {
  const { points, width, line, straight } = s;
  if (points.length === STRIDE) return [ellipse(points[0], points[1], width / 2)];
  const draw = straight ? ruledOutline : penOutline;
  if (line === "solid") return [draw(points, width)];

  const total = pathLength(points);
  if (line === "dotted") {
    const stops = Array.from({ length: Math.floor(total / (width * DASH.dotted[1])) + 1 }, (_, i) => i * width * 3);
    return Array.from(walk(points, stops), ([x, y, p]) => ellipse(x, y, (width / 2) * (straight ? 1 : 0.7 + p * 0.6)));
  }
  const [on, off] = [DASH.dashed[0] * width, DASH.dashed[1] * width];
  const out: Outline[] = [];
  for (let at = 0; at < total; at += on + off) out.push(draw(slice(points, at, Math.min(total, at + on)), width));
  return out;
}

/** Ruled bars have corners; everything else is smooth. */
const isBar = (o: Outline) => o.length === 4;

/** An outline as a start point and quadratic segments `[cx, cy, x, y]`, or straight ones `[x, y]`. */
export function segments(o: Outline): { start: [number, number]; curves: number[][] } {
  if (isBar(o)) return { start: o[0], curves: o.slice(1) };
  const mid = (i: number): [number, number] => {
    const [a, b] = [o[i % o.length], o[(i + 1) % o.length]];
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  };
  return { start: mid(o.length - 1), curves: o.map((p, i) => [p[0], p[1], ...mid(i)]) };
}

const fmt = (n: number) => String(Math.round(n * 100) / 100);

/** SVG path data for a set of outlines. */
export function pathData(list: Outline[]): string {
  let d = "";
  for (const o of list) {
    if (o.length < 3) continue;
    const { start, curves } = segments(o);
    d += `M${start.map(fmt).join(" ")}`;
    for (const c of curves) d += (c.length === 2 ? "L" : "Q") + c.map(fmt).join(" ");
    d += "Z";
  }
  return d;
}
