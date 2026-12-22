/** Makes computed edges look drawn: a little wander, corners that overshoot, weight at both ends. */

import { type Ink, outlines, pathData } from "./outline.ts";
import type { Vec2 } from "../core/model.ts";

/** Small repeatable random source, so a view redraws the same way every time. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One hand-drawn pass over a polyline. */
export function handDrawn(line: Vec2[], width: number, random: () => number): Ink {
  const total = line.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - line[i][0], p[1] - line[i][1]), 0);
  const n = line.length;
  const over = Math.min(7, total * 0.05) * (0.4 + random());
  const extend = (a: Vec2, b: Vec2): Vec2 => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [b[0] + ((b[0] - a[0]) / l) * over, b[1] + ((b[1] - a[1]) / l) * over];
  };
  // A closed curve runs on over its own start, as a drawn circle does. Open lines overshoot their corners.
  const closed = n > 5 && Math.hypot(line[0][0] - line[n - 1][0], line[0][1] - line[n - 1][1]) < 6;
  const path = closed
    ? [...line.slice(0, -1), ...line.slice(0, 3)]
    : [extend(line[1], line[0]), ...line.slice(1, -1), extend(line[n - 2], line[n - 1])];

  // Slow drift off the true line, a fraction of a pixel to about two on long runs.
  const drift = Math.min(1.7, 0.25 + total * 0.0035);
  const [f1, f2, a1, a2] = [0.6 + random(), 1.4 + random() * 1.6, random() * 6.3, random() * 6.3];
  const points: number[] = [];
  let at = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const [[ax, ay], [bx, by]] = [path[i], path[i + 1]];
    const l = Math.hypot(bx - ax, by - ay) || 1;
    const steps = Math.max(1, Math.min(14, Math.round(l / 22)));
    for (let k = i ? 1 : 0; k <= steps; k++) {
      const u = (at + (l * k) / steps) / (total || 1);
      const off = drift * (Math.sin(u * f1 * 6.3 + a1) * 0.7 + Math.sin(u * f2 * 6.3 + a2) * 0.3);
      const press = 0.42 + 0.3 * Math.abs(2 * u - 1) ** 3 + (random() - 0.5) * 0.06;
      points.push(ax + ((bx - ax) * k) / steps - ((by - ay) / l) * off, ay + ((by - ay) * k) / steps + ((bx - ax) / l) * off, press, 0);
    }
    at += l;
  }
  return { points, width, line: "solid", straight: false };
}

export const handPath = (line: Vec2[], width: number, random: () => number) =>
  pathData(outlines(handDrawn(line, width, random)));
