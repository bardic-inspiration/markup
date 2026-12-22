/** Draws strokes on 2D canvases. */

import type { Stroke, Vec2 } from "../core/model.ts";
import { type Ink, type Outline, outlines, pathData } from "../ink/outline.ts";

const paths = new WeakMap<Ink, Path2D>();
const shapes = new WeakMap<Ink, Outline[]>();

export function pathOf(s: Ink): Path2D {
  let p = paths.get(s);
  if (!p) {
    p = new Path2D(pathData(outlines(s)));
    paths.set(s, p);
  }
  return p;
}

export function drawStrokes(ctx: CanvasRenderingContext2D, strokes: Stroke[]) {
  for (const s of strokes) {
    ctx.fillStyle = s.color;
    ctx.fill(pathOf(s));
  }
}

/** Maps canvas pixels to where a tilted picture plane shows them. */
export type Warp = (x: number, y: number) => Vec2;

/** The projective map taking a canvas's four corners (from top left, clockwise) to four screen points. */
export function warp(size: Vec2, [a, b, c, d]: Vec2[]): Warp {
  const [dx1, dx2, sx] = [b[0] - c[0], d[0] - c[0], a[0] - b[0] + c[0] - d[0]];
  const [dy1, dy2, sy] = [b[1] - c[1], d[1] - c[1], a[1] - b[1] + c[1] - d[1]];
  const det = dx1 * dy2 - dx2 * dy1 || 1e-9;
  const g = (sx * dy2 - dx2 * sy) / det;
  const h = (dx1 * sy - sx * dy1) / det;
  const m = [b[0] - a[0] + g * b[0], d[0] - a[0] + h * d[0], a[0], b[1] - a[1] + g * b[1], d[1] - a[1] + h * d[1], a[1]];
  return (x, y) => {
    const [u, v] = [x / size[0], y / size[1]];
    const w = g * u + h * v + 1;
    return [(m[0] * u + m[1] * v + m[2]) / w, (m[3] * u + m[4] * v + m[5]) / w];
  };
}

/** Strokes on a plane seen at an angle. */
export function drawWarped(ctx: CanvasRenderingContext2D, strokes: Stroke[], to: Warp) {
  for (const s of strokes) {
    let list = shapes.get(s);
    if (!list) {
      list = outlines(s);
      shapes.set(s, list);
    }
    ctx.beginPath();
    for (const o of list) {
      o.forEach(([x, y], i) => (i ? ctx.lineTo(...to(x, y)) : ctx.moveTo(...to(x, y))));
      ctx.closePath();
    }
    ctx.fillStyle = ctx.strokeStyle = s.color;
    ctx.fill();
    // Seen from afar a line can be thinner than a pixel; keep it legible.
    ctx.lineWidth = 0.6;
    ctx.stroke();
  }
}
