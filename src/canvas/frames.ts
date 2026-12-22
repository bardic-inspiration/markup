/** Canvases as they appear in camera mode: rounded frames in space, with a marker showing where each one looks. */

import { add, axes, frame, fromNdc, length, mul, project, sub } from "../core/camera.ts";
import type { Canvas, Pose, Vec2, Vec3 } from "../core/model.ts";
import { within } from "../ink/geometry.ts";

/** The one colour in the interface. It never appears in the model or the ink palette. */
const BLUE = "33, 86, 255";

export interface Frame {
  canvas: Canvas;
  /** Screen corners from top left, clockwise. */
  corners: Vec2[];
  outline: Vec2[];
  centre: Vec2;
  /** Which way the view looks, on screen. Short when it looks at or away from us. */
  heading: Vec2;
  /** 0 to 1: distant and hidden frames are fainter. */
  strength: number;
  plan: boolean;
  area: number;
}

const ROUND = 0.035;
const ARC = 6;

/** A frame's rounded outline in the world. */
function rounded([a, b, c, d]: Vec3[]): Vec3[] {
  const [across, down] = [sub(b, a), sub(d, a)];
  const [w, h] = [length(across), length(down)];
  const r = Math.min(w, h) * ROUND;
  const [x, y] = [mul(across, r / w), mul(down, r / h)];
  const corner = (at: Vec3, from: number, sx: number, sy: number): Vec3[] =>
    Array.from({ length: ARC + 1 }, (_, i) => {
      const t = from + (i / ARC) * (Math.PI / 2);
      return add(at, add(mul(x, sx + Math.cos(t)), mul(y, sy + Math.sin(t))));
    });
  return [
    ...corner(a, Math.PI, 1, 1),
    ...corner(b, -Math.PI / 2, -1, 1),
    ...corner(c, 0, -1, -1),
    ...corner(d, Math.PI / 2, 1, -1),
  ];
}

/** Where a canvas appears, or null if it is behind the camera. `depth` is how far in front of its own camera it hangs. */
export function placeFrame(c: Canvas, depth: number, view: Pose, window: Vec2, hidden: boolean): Frame | null {
  const corners3 = frame(c.pose, depth);
  const to = (p: Vec3): Vec2 | null => {
    const n = project(view, p);
    return n && fromNdc(window, n);
  };
  const outline = rounded(corners3).map(to);
  const corners = corners3.map(to);
  const middle3 = mul(corners3.reduce(add), 1 / 4);
  const centre = to(middle3);
  if (!centre || outline.some((p) => !p) || corners.some((p) => !p)) return null;

  const { forward } = axes(c.pose);
  const tip = to(add(middle3, mul(forward, depth * 0.01)));
  // Screen length the same step would have if it ran straight across the view.
  const reach = depth * 0.01 * unitScale(view, window, length(sub(middle3, view.position)));
  const heading: Vec2 = tip ? [(tip[0] - centre[0]) / reach, (tip[1] - centre[1]) / reach] : [0, 0];

  const area = Math.abs(shoelace(corners as Vec2[]));
  // A frame you are standing in would only be in the way.
  const full = area / (window[0] * window[1]);
  const near = full > 0.7 ? Math.max(0, 1 - (full - 0.7) / 0.6) : 1;
  const far = Math.min(1, Math.sqrt(area) / 60);
  return {
    canvas: c,
    corners: corners as Vec2[],
    outline: outline as Vec2[],
    centre,
    heading,
    strength: near * (0.35 + 0.65 * far) * (hidden ? 0.35 : 1),
    plan: c.base !== null,
    area,
  };
}

/** Screen pixels per world unit at a distance. */
function unitScale(view: Pose, window: Vec2, away: number): number {
  return view.projection === "perspective"
    ? window[1] / (2 * Math.tan((view.fov_deg * Math.PI) / 360) * Math.max(away, 1e-6))
    : window[1] / view.height;
}

function shoelace(p: Vec2[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length];
    a += p[i][0] * q[1] - q[0] * p[i][1];
  }
  return a / 2;
}

function trace(ctx: CanvasRenderingContext2D, points: Vec2[]) {
  ctx.beginPath();
  for (const [x, y] of points) ctx.lineTo(x, y);
  ctx.closePath();
}

const RING = 9;

export function drawFrame(ctx: CanvasRenderingContext2D, f: Frame, active: boolean) {
  const k = active ? 1 : f.strength;
  if (k <= 0.01) return;
  trace(ctx, f.outline);
  ctx.fillStyle = `rgba(${BLUE}, ${0.045 * k + (active ? 0.02 : 0)})`;
  ctx.fill();
  ctx.lineWidth = active ? 2.25 : 1.5;
  ctx.strokeStyle = `rgba(${BLUE}, ${k})`;
  ctx.stroke();

  // The view tag from a plan drawing: a ring, and a solid point on the side it looks toward.
  const [x, y] = f.centre;
  ctx.save();
  ctx.globalAlpha = k;
  ctx.fillStyle = `rgb(${BLUE})`;
  if (!f.plan) {
    const l = Math.min(1, Math.hypot(...f.heading));
    if (l > 0.12) {
      const a = Math.atan2(f.heading[1], f.heading[0]);
      const tip = RING + 3 + 7 * l;
      const spread = Math.acos(RING / tip);
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * tip, y + Math.sin(a) * tip);
      ctx.arc(x, y, RING, a + spread, a - spread, true);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.beginPath();
  ctx.arc(x, y, RING, 0, Math.PI * 2);
  ctx.fillStyle = "#fff";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.stroke();
  if (f.plan) {
    // Plan view: the crosshair of a survey point.
    ctx.beginPath();
    ctx.moveTo(x - RING, y);
    ctx.lineTo(x + RING, y);
    ctx.moveTo(x, y - RING);
    ctx.lineTo(x, y + RING);
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.restore();
}

/** The frame under a point: a marker first, then the smallest frame around it. */
export function frameAt(frames: Frame[], x: number, y: number): Frame | null {
  const near = frames
    .map((f) => ({ f, d: Math.hypot(f.centre[0] - x, f.centre[1] - y) }))
    .filter(({ d }) => d < 22)
    .sort((a, b) => a.d - b.d)[0];
  if (near) return near.f;
  return frames.filter((f) => f.strength > 0.05 && within(f.corners, x, y)).sort((a, b) => a.area - b.area)[0] ?? null;
}
