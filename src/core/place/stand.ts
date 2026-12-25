/**
 * Where a drawing with no lines to go by stands or lies on the model, read from the depth of what is
 * behind it. Pixels are those of a canvas `WIDTH` wide.
 */

import { add, cross, dot, length, mul, sub } from "../camera.ts";
import type { Vec2, Vec3 } from "../model.ts";
import { type View, WIDTH } from "./frame.ts";

/** A flat surface all the ink of a drawing is on. */
export interface Plane {
  point: Vec3;
  normal: Vec3;
}

/** Cosine of 37 degrees: how far a level surface, or a view looking down, may tilt. */
const TILT = 0.8;
/** Least height of a standing drawing, as a share of its width. */
const TALL = 0.62;
/** How far from a pixel its level surface may be. */
const NEAR = 9;
/** How far above or below the face of a low step its level surface may be. */
const STEP = 44;
/** How much farther or nearer than the face that surface may be, as a share of its distance, or of the diagonal in a parallel view. */
const SAME = 0.15;
/** Half the width a normal is measured over. */
const SPAN = 1.5;

/** The level surface at a pixel of the model, or at the foot or head of a low step there. */
function surfaceAt(view: View, depth: (x: number, y: number) => number, x: number, y: number): Vec3 | null {
  /** The middle of a pixel of the canvas, which is what a depth is given for. */
  const snap = (v: number) => (Math.floor(v / view.zoom) + 0.5) * view.zoom;
  const point = (x: number, y: number): Vec3 | null => {
    const [px, py] = [snap(x), snap(y)];
    const d = depth(px, py);
    return Number.isFinite(d) ? view.at(px, py, d) : null;
  };
  const level = (x: number, y: number): Vec3 | null => {
    const p = point(x, y);
    if (!p) return null;
    // Toward whichever neighbor is closer, so that an edge doesn't tilt the answer.
    const span = SPAN * Math.max(1, view.zoom);
    const side = (dx: number, dy: number): Vec3 | null => {
      const [a, b] = [point(x - dx, y - dy), point(x + dx, y + dy)];
      const [back, on] = [a && sub(p, a), b && sub(b, p)];
      return back && on ? (length(back) < length(on) ? back : on) : (back ?? on);
    };
    const [u, v] = [side(span, 0), side(0, span)];
    if (!u || !v) return null;
    let n = cross(u, v);
    // The side that shows: a ceiling seen from below isn't level ground.
    if (dot(n, view.toward(x, y)) > 0) n = mul(n, -1);
    return n[2] > length(n) * TILT ? p : null;
  };

  for (let r = 0; r <= NEAR; r += 3) {
    for (let i = 0; i < (r ? 8 : 1); i++) {
      const p = level(x + r * Math.cos((i * Math.PI) / 4), y + r * Math.sin((i * Math.PI) / 4));
      if (p) return p;
    }
  }
  const face = point(x, y);
  if (!face) return null;
  const far = (view.parallel ? 1 : dot(sub(face, view.eye), view.forward)) * SAME;
  for (const way of [1, -1]) {
    for (let k = 2; k <= STEP; k += 2) {
      const p = level(x, y + way * k);
      if (p && Math.abs(dot(sub(p, face), view.forward)) < far) return p;
    }
  }
  return null;
}

/** Where ink at a pixel meets a plane, as a depth. Null when it doesn't where the view can see it. */
export function depthOn(view: View, { point, normal }: Plane, [x, y]: Vec2): number | null {
  const t = dot(sub(point, view.at(x, y, 0)), normal) / dot(view.toward(x, y), normal);
  return view.shows(t) ? t : null;
}

/**
 * The plane of a drawing with this ink. Looking down, it lies flat under its middle. Otherwise it
 * stands upright, facing the eye, where its lowest point meets a level surface. Null when nothing
 * there holds it.
 */
export function planeOf(view: View, depth: (x: number, y: number) => number, ink: Vec2[]): Plane | null {
  const box = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
  let low = ink[0];
  for (const [x, y] of ink) {
    box.left = Math.min(box.left, x);
    box.right = Math.max(box.right, x);
    box.top = Math.min(box.top, y);
    box.bottom = Math.max(box.bottom, y);
    if (y > low[1]) low = [x, y];
  }
  let plane: Plane | null = null;
  if (view.forward[2] < -TILT) {
    const point = surfaceAt(view, depth, (box.left + box.right) / 2, (box.top + box.bottom) / 2);
    if (point) plane = { point, normal: [0, 0, 1] };
  } else {
    const onCanvas = low[0] >= 0 && low[0] <= WIDTH && low[1] >= 0 && low[1] <= view.height;
    if (box.bottom - box.top < (box.right - box.left) * TALL || !onCanvas) return null;
    const point = surfaceAt(view, depth, ...low);
    if (point) {
      const [x, y] = view.parallel ? mul(view.forward, -1) : sub(view.eye, point);
      plane = { point, normal: mul([x, y, 0], 1 / Math.hypot(x, y)) };
    }
  }
  // All of it has to land on the plane.
  return plane && ink.every((p) => depthOn(view, plane, p) !== null) ? plane : null;
}

/** A plane square to the view, one deep. */
export function facing(view: View): Plane {
  return { point: add(view.eye, view.forward), normal: mul(view.forward, -1) };
}
