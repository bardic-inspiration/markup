/** Perspective guides: vanishing points and horizon from a pose, and snapping lines to them. */

import { axes, cross, dot, fromNdc, unit } from "./camera.ts";
import { type Canvas, type Pose, STRIDE, type Vec2, type Vec3 } from "./model.ts";

/** Lines converge on a point, or run parallel in a direction. Canvas pixels. */
export type Guide = { at: Vec2 } | { along: Vec2 };

const AXES: Vec3[] = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];

/** Where lines running in world direction `d` converge in the picture. */
function vanish(p: Pose, size: Vec2, d: Vec3): Guide | null {
  const { right, up, forward } = axes(p);
  const [x, y, z] = [dot(d, right), dot(d, up), dot(d, forward)];
  if (p.projection === "perspective" && Math.abs(z) > 1e-3) {
    const h = Math.tan((p.fov_deg * Math.PI) / 360);
    return { at: fromNdc(size, [x / (z * h * p.aspect) - p.shift[0], y / (z * h) - p.shift[1]]) };
  }
  const l = Math.hypot(x, y);
  return l < 1e-3 ? null : { along: [x / l, -y / l] };
}

/** Hand-placed points win; otherwise the world axes as the pose sees them. */
export function guidesFor(c: Canvas): Guide[] {
  if (c.guides.length) return c.guides.map((at) => ({ at }));
  return AXES.map((d) => vanish(c.pose, c.size, d)).filter((g) => g !== null);
}

/** Two points on the horizon, or null when the view has none. */
export function horizon(c: Canvas): [Vec2, Vec2] | null {
  if (c.guides.length >= 2) return [c.guides[0], c.guides[1]];
  if (c.pose.projection === "parallel") return null;
  // Level directions either side of the view axis, or across it when looking level.
  const { forward, right } = axes(c.pose);
  const level = unit([forward[0], forward[1], 0]);
  if (Math.abs(forward[2]) > 0.98) return null;
  const side = Math.abs(right[2]) < 1e-9 ? right : unit(cross(level, [0, 0, 1]));
  const pair = [1, -1].map((s) =>
    vanish(c.pose, c.size, unit([level[0] + s * side[0] * 0.5, level[1] + s * side[1] * 0.5, 0])),
  );
  return pair.every((g) => g && "at" in g) ? (pair.map((g) => (g as { at: Vec2 }).at) as [Vec2, Vec2]) : null;
}

/** Unit direction of a guide through a point. */
export function directionAt(g: Guide, from: Vec2): Vec2 | null {
  if ("along" in g) return g.along;
  const [dx, dy] = [g.at[0] - from[0], g.at[1] - from[1]];
  const l = Math.hypot(dx, dy);
  return l < 1 ? null : [dx / l, dy / l];
}

/** Swing the end of a line onto the closest guide, if one is within `within` degrees. */
export function snapEnd(from: Vec2, to: Vec2, guides: Guide[], within = 7): Vec2 | null {
  const v: Vec2 = [to[0] - from[0], to[1] - from[1]];
  const l = Math.hypot(v[0], v[1]);
  if (l < 2) return null;
  let best: { off: number; end: Vec2 } | null = null;
  for (const g of guides) {
    const d = directionAt(g, from);
    if (!d) continue;
    const along = v[0] * d[0] + v[1] * d[1];
    const off = Math.acos(Math.min(1, Math.abs(along) / l));
    if (off < (within * Math.PI) / 180 && (!best || off < best.off)) {
      best = { off, end: [from[0] + d[0] * along, from[1] + d[1] * along] };
    }
  }
  return best?.end ?? null;
}

/** If a freehand stroke is nearly straight and nearly on a guide, lay it on the guide, keeping its pressure. */
export function snapStroke(points: number[], guides: Guide[]): number[] | null {
  const n = points.length;
  const a: Vec2 = [points[0], points[1]];
  const b: Vec2 = [points[n - STRIDE], points[n - STRIDE + 1]];
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (l < 24) return null;
  const [ux, uy] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  for (let i = 0; i < n; i += STRIDE) {
    const off = Math.abs((points[i] - a[0]) * uy - (points[i + 1] - a[1]) * ux);
    if (off > Math.max(3, l * 0.03)) return null;
  }
  const end = snapEnd(a, b, guides, 5);
  if (!end) return null;
  const out = points.slice();
  const [ex, ey] = [end[0] - a[0], end[1] - a[1]];
  for (let i = 0; i < n; i += STRIDE) {
    const t = ((points[i] - a[0]) * ux + (points[i + 1] - a[1]) * uy) / l;
    out[i] = a[0] + ex * t;
    out[i + 1] = a[1] + ey * t;
  }
  return out;
}
