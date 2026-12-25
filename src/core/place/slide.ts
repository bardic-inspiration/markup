/**
 * Moving a drawing nearer or farther by hand: the plane it is dragged by, where to look from, and
 * what distance a pointer asks for. All distances are along the view axis of the drawing's canvas.
 */

import { add, axes, distance as reach, dot, fillWith, fromNdc, length, mul, project, ray, sub, toNdc, unit } from "../camera.ts";
import { type Canvas, type Pose, STRIDE, type Vec2, type Vec3 } from "../model.ts";
import type { Place } from "./index.ts";
import type { PlacedStroke } from "./keep.ts";

/** How near the computed place a drag stops at it, in screen pixels. */
const STICK = 7;
/** Sine of the angle between sight line and view below which the pointer can't say how far along it is. */
const ALONG = 0.2;
/** How many times nearer or farther one drag can take a drawing in perspective. */
const FAR = 50;
/** Room between the ink and the edge of its plane, as a share of the canvas width. */
const PAD = 0.012;

/** Corners of the box around a drawing's ink, in canvas pixels. */
function boxOf(c: Canvas, drawing: string, pad = 0): Vec2[] {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const s of c.strokes) {
    if (s.drawing !== drawing) continue;
    for (let i = 0; i < s.points.length; i += STRIDE) {
      left = Math.min(left, s.points[i]);
      right = Math.max(right, s.points[i]);
      top = Math.min(top, s.points[i + 1]);
      bottom = Math.max(bottom, s.points[i + 1]);
    }
  }
  return [
    [left - pad, top - pad],
    [right + pad, top - pad],
    [right + pad, bottom + pad],
    [left - pad, bottom + pad],
  ];
}

/** The canvas pixel in the middle of a drawing's ink. */
export function middleOf(c: Canvas, drawing: string): Vec2 {
  const [a, , b] = boxOf(c, drawing);
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

/** The point of a canvas pixel's sight line that is this far along the view axis. */
function sightAt(c: Canvas, [x, y]: Vec2, distance: number): Vec3 {
  const r = ray(c.pose, toNdc(c.size, x, y));
  return add(r.origin, mul(r.direction, distance));
}

/** How far along its canvas's view axis the middle of a placed drawing's box is. */
export const distanceOf = (pose: Pose, place: Place) =>
  dot(sub(mul(add(place.box.min, place.box.max), 0.5), pose.position), axes(pose).forward);

/** The plane a drawing is dragged by: square to its view, around its ink. */
export interface Rail {
  corners: Vec3[];
  /** Where each corner's sight line starts. */
  eyes: Vec3[];
  handle: Vec3;
}

export function railOf(c: Canvas, drawing: string, distance: number): Rail {
  const box = boxOf(c, drawing, c.size[0] * PAD);
  return {
    corners: box.map((q) => sightAt(c, q, distance)),
    eyes: box.map((q) => ray(c.pose, toNdc(c.size, ...q)).origin),
    handle: sightAt(c, middleOf(c, drawing), distance),
  };
}

/** A drag of a drawing's plane, seen through `view` on a screen. */
export interface Drag {
  canvas: Canvas;
  drawing: string;
  view: Pose;
  screen: Vec2;
  /** Where the pointer went down, and the drawing's distance then. */
  from: Vec2;
  distance: number;
  /** The distance the model and the other views give it. Null when they don't. */
  computed: number | null;
}

/**
 * The distance a drag asks for with the pointer at `at`: the drawing follows the pointer along its
 * sight line. Seen straight along that line, up is farther. Null when the pointer says nothing.
 */
export function dragged(d: Drag, at: Vec2): number | null {
  const { canvas, view, screen } = d;
  const middle = middleOf(canvas, d.drawing);
  const start = sightAt(canvas, middle, d.distance);
  const rail = ray(canvas.pose, toNdc(canvas.size, ...middle)).direction;
  const look = (q: Vec2) => ray(view, toNdc(screen, ...q));
  const toStart = view.projection === "perspective" ? sub(start, view.position) : axes(view).forward;
  const lean = dot(unit(rail), unit(toStart));
  const straight = Math.sqrt(Math.max(0, 1 - lean * lean)) < ALONG;

  let to: number;
  /** Screen pixels between the pointer and the computed place. */
  let off: (computed: number) => number;
  if (straight) {
    const depth = dot(sub(start, view.position), axes(view).forward);
    const high = view.projection === "perspective" ? 2 * Math.tan((view.fov_deg * Math.PI) / 360) * depth : view.height;
    const pixel = Math.abs(high) / screen[1] / length(rail);
    to = d.distance + (d.from[1] - at[1]) * pixel;
    off = (computed) => Math.abs(to - computed) / pixel;
  } else {
    // How far along the sight line is nearest to what is under a pointer.
    const along = (q: Vec2): number | null => {
      const { origin, direction } = look(q);
      const w = sub(start, origin);
      const [a, b, c] = [dot(rail, rail), dot(rail, direction), dot(direction, direction)];
      const [u, v] = [dot(rail, w), dot(direction, w)];
      const n = a * c - b * b;
      // Behind the eye, past where the line runs out of sight.
      if (view.projection === "perspective" && a * v - b * u <= 0) return null;
      return (b * v - c * u) / n;
    };
    const [was, now] = [along(d.from), along(at)];
    if (was === null || now === null) return null;
    to = d.distance + now - was;
    const shown = (distance: number) => {
      const n = project(view, sightAt(canvas, middle, distance));
      return n && fromNdc(screen, n);
    };
    off = (computed) => {
      const [p, q] = [shown(to), shown(computed)];
      return p && q ? Math.hypot(p[0] - q[0], p[1] - q[1]) : Infinity;
    };
  }
  // A parallel view also shows what is beside and behind its eye.
  if (canvas.pose.projection === "perspective") to = Math.min(d.distance * FAR, Math.max(d.distance / FAR, to));
  return d.computed !== null && off(d.computed) <= STICK ? d.computed : to;
}

/** Where to look at a drawing's plane from: beside its sight lines, a little above and behind. */
export function besideView(c: Canvas, drawing: string, distance: number, from: Pose): Pose {
  const middle = middleOf(c, drawing);
  const along = unit(ray(c.pose, toNdc(c.size, ...middle)).direction);
  const up: Vec3 = [0, 0, 1];
  const level: Vec3 = [along[0], along[1], 0];
  // 60 degrees off the sight line, with farther to the right. A plan is seen from its own foot.
  const steep = length(level) < 0.4;
  const [h, side]: [Vec3, Vec3] = steep
    ? [[0, 0, 0], unit([-axes(c.pose).right[1], axes(c.pose).right[0], 0])]
    : [unit(level), unit([-along[1], along[0], 0])];
  const flat = unit(add(mul(h, 0.5), mul(side, steep ? 1 : Math.sqrt(3) / 2)));
  const tilt = 0.4;
  const forward = add(mul(flat, Math.cos(tilt)), mul(up, -Math.sin(tilt)));
  const { corners, handle } = railOf(c, drawing, distance);
  const span = length(sub(corners[2], corners[0]));
  // Room to drag both ways.
  const room = c.pose.projection === "perspective" ? Math.abs(distance) * 0.35 : span;
  const points = [...corners, add(handle, mul(along, room)), sub(handle, mul(along, room))];
  const box = (f: (...n: number[]) => number) => [0, 1, 2].map((i) => f(...points.map((p) => p[i]))) as Vec3;
  const base = { target: handle, position: sub(handle, mul(forward, reach(from) || 1)), up, aspect: from.aspect, shift: [0, 0] as Vec2 };
  const pose: Pose = { ...base, projection: "perspective", fov_deg: 40 };
  return fillWith(pose, box(Math.min), box(Math.max), { x: 0.3, top: 0.18, bottom: 0.28 });
}

/** The placed stroke on screen under a point, or null. */
export function inkAt(strokes: PlacedStroke[], view: Pose, screen: Vec2, [x, y]: Vec2, radius: number): string | null {
  let [best, found] = [radius, null as string | null];
  for (const { id, points } of strokes) {
    let last: Vec2 | null = null;
    for (const v of points) {
      const n = project(view, v);
      const p = n && fromNdc(screen, n);
      if (p) {
        const [ax, ay] = last ?? p;
        const [dx, dy] = [p[0] - ax, p[1] - ay];
        const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
        const off = Math.hypot(ax + t * dx - x, ay + t * dy - y);
        if (off <= best) [best, found] = [off, id];
      }
      last = p;
    }
  }
  return found;
}
