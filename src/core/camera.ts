/**
 * Camera math on poses. A pose is the only description of a camera in the app; the
 * matrices the viewer uses, the ones exports carry, and navigation all come from here.
 * Matrices are column-major, OpenGL convention, as in three.js.
 */

import type { Pose, Vec2, Vec3 } from "./model.ts";

export type Mat4 = number[];

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const length = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: Vec3): Vec3 => mul(a, 1 / (length(a) || 1));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const mix3 = (a: Vec3, b: Vec3, t: number): Vec3 => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const RAD = Math.PI / 180;

export interface Axes {
  right: Vec3;
  up: Vec3;
  forward: Vec3;
}

export function axes(p: Pose): Axes {
  const forward = unit(sub(p.target, p.position));
  let right = cross(forward, p.up);
  if (length(right) < 1e-9) right = cross(forward, Math.abs(forward[2]) > 0.9 ? [0, 1, 0] : [0, 0, 1]);
  right = unit(right);
  return { right, up: cross(right, forward), forward };
}

export const distance = (p: Pose) => length(sub(p.target, p.position));

/** Half the visible height at unit distance (perspective) or anywhere (parallel). */
const halfHeight = (p: Pose) => (p.projection === "perspective" ? Math.tan((p.fov_deg * RAD) / 2) : p.height / 2);

/** Visible height at the target, in project units. */
export const heightAtTarget = (p: Pose) =>
  p.projection === "perspective" ? 2 * halfHeight(p) * distance(p) : p.height;

export function viewMatrix(p: Pose): Mat4 {
  const { right: r, up: u, forward: f } = axes(p);
  const e = p.position;
  return [r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0, -dot(r, e), -dot(u, e), dot(f, e), 1];
}

export function projectionMatrix(p: Pose, near: number, far: number): Mat4 {
  const h = halfHeight(p);
  const [sx, sy] = p.shift;
  if (p.projection === "perspective") {
    const d = near - far;
    return [1 / (h * p.aspect), 0, 0, 0, 0, 1 / h, 0, 0, sx, sy, (near + far) / d, -1, 0, 0, (2 * near * far) / d, 0];
  }
  const d = far - near;
  return [1 / (h * p.aspect), 0, 0, 0, 0, 1 / h, 0, 0, 0, 0, -2 / d, 0, -sx, -sy, -(far + near) / d, 1];
}

/** World point to normalized device coordinates, or null when it is behind the camera. */
export function project(p: Pose, point: Vec3): Vec2 | null {
  const { right, up, forward } = axes(p);
  const v = sub(point, p.position);
  const z = dot(v, forward);
  const h = halfHeight(p);
  const k = p.projection === "perspective" ? z : 1;
  if (p.projection === "perspective" && z <= 1e-9) return null;
  return [dot(v, right) / (h * p.aspect * k) - p.shift[0], dot(v, up) / (h * k) - p.shift[1]];
}

/** The world ray under a point in normalized device coordinates. Directions reach unit depth, not unit length. */
export function ray(p: Pose, ndc: Vec2): { origin: Vec3; direction: Vec3 } {
  const { right, up, forward } = axes(p);
  const h = halfHeight(p);
  const across = add(mul(right, (ndc[0] + p.shift[0]) * h * p.aspect), mul(up, (ndc[1] + p.shift[1]) * h));
  return p.projection === "perspective"
    ? { origin: p.position, direction: add(forward, across) }
    : { origin: add(p.position, across), direction: forward };
}

export const toNdc = (size: Vec2, x: number, y: number): Vec2 => [(2 * x) / size[0] - 1, 1 - (2 * y) / size[1]];
export const fromNdc = (size: Vec2, n: Vec2): Vec2 => [((n[0] + 1) * size[0]) / 2, ((1 - n[1]) * size[1]) / 2];

/** Corners of the picture plane at a given depth: top left, top right, bottom right, bottom left. */
export function frame(p: Pose, depth: number): Vec3[] {
  const corners: Vec2[] = [
    [-1, 1],
    [1, 1],
    [1, -1],
    [-1, -1],
  ];
  return corners.map((n) => {
    const r = ray(p, n);
    return add(r.origin, mul(r.direction, depth));
  });
}

/** The same view, widened so all of it fits a window of another shape. */
export function fitAspect(p: Pose, aspect: number): Pose {
  const grow = Math.max(1, p.aspect / aspect);
  const shift: Vec2 = [(p.shift[0] * p.aspect) / (aspect * grow), p.shift[1] / grow];
  return p.projection === "perspective"
    ? { ...p, aspect, shift, fov_deg: (2 * Math.atan(halfHeight(p) * grow)) / RAD }
    : { ...p, aspect, shift, height: p.height * grow };
}

/** How a canvas sits in a window: `screen = canvas * scale + offset`. */
export interface Zoom {
  scale: number;
  x: number;
  y: number;
}

/** The camera that shows, filling a window, exactly what a zoomed and panned canvas shows there. */
export function throughWindow(p: Pose, size: Vec2, zoom: Zoom, window: Vec2): Pose {
  const grow = window[1] / (size[1] * zoom.scale);
  const aspect = window[0] / window[1];
  const middle = toNdc(size, (window[0] / 2 - zoom.x) / zoom.scale, (window[1] / 2 - zoom.y) / zoom.scale);
  const shift: Vec2 = [
    ((middle[0] + p.shift[0]) * p.aspect) / (grow * aspect),
    (middle[1] + p.shift[1]) / grow,
  ];
  if (p.projection === "perspective") {
    return { ...p, aspect, shift, fov_deg: (2 * Math.atan(halfHeight(p) * grow)) / RAD };
  }
  // Off-center in a parallel view is just somewhere else.
  const { right, up } = axes(p);
  const height = p.height * grow;
  const move = add(mul(right, (shift[0] * height * aspect) / 2), mul(up, (shift[1] * height) / 2));
  return { ...p, aspect, height, shift: [0, 0], position: add(p.position, move), target: add(p.target, move) };
}

/** The same eye looking straight at what is now mid-picture, with the lens unshifted. */
export function straighten(p: Pose): Pose {
  if (!p.shift[0] && !p.shift[1]) return p;
  const r = ray(p, [0, 0]);
  const target = add(r.origin, mul(r.direction, distance(p)));
  return { ...p, shift: [0, 0], target, position: r.origin };
}

/** Parallel views navigate and fly as the perspective that shows the same thing at the target. */
export function asPerspective(p: Pose, fov_deg = 45): Pose {
  if (p.projection === "perspective") return p;
  const { forward, right, up } = axes(p);
  // A shifted parallel view is a moved one, so the shift can go.
  const slide = add(mul(right, (p.shift[0] * p.height * p.aspect) / 2), mul(up, (p.shift[1] * p.height) / 2));
  const target = add(p.target, slide);
  const d = p.height / 2 / Math.tan((fov_deg * RAD) / 2);
  const { height: _, ...rest } = p;
  return { ...rest, projection: "perspective", fov_deg, target, position: sub(target, mul(forward, d)), shift: [0, 0] };
}

export function asParallel(p: Pose): Pose {
  if (p.projection === "parallel") return p;
  const { fov_deg: _, ...rest } = p;
  return { ...rest, projection: "parallel", height: heightAtTarget(p), shift: [0, 0] };
}

/* Navigation: yaw about world Z and pitch, taken from the right vector so straight-down views have no pole. */

interface Turn {
  yaw: number;
  pitch: number;
}

function turnOf(p: Pose): Turn {
  const { right, forward } = axes(p);
  return { yaw: Math.atan2(right[1], right[0]), pitch: Math.asin(clamp(-forward[2], -1, 1)) };
}

function turned(p: Pose, t: Turn, target = p.target, d = distance(p)): Pose {
  const [c, s] = [Math.cos(t.yaw), Math.sin(t.yaw)];
  const back: Vec3 = [s * Math.cos(t.pitch), -c * Math.cos(t.pitch), Math.sin(t.pitch)];
  return { ...p, target, position: add(target, mul(back, d)), up: cross(back, [c, s, 0]) };
}

const LIMIT = Math.PI / 2;

/** Turn around the target. Angles in radians. */
export function orbit(p: Pose, dx: number, dy: number): Pose {
  const t = turnOf(p);
  return turned(p, { yaw: t.yaw - dx, pitch: clamp(t.pitch + dy, -LIMIT, LIMIT) });
}

/** Turn the head: the eye stays, the target swings. */
export function look(p: Pose, dx: number, dy: number): Pose {
  const t = turnOf(p);
  const swung = turned(p, { yaw: t.yaw - dx, pitch: clamp(t.pitch + dy, -LIMIT, LIMIT) });
  const move = sub(p.position, swung.position);
  return { ...swung, position: p.position, target: add(swung.target, move) };
}

/** Slide so the point under the cursor at target depth follows it. Deltas in fractions of the window height. */
export function pan(p: Pose, dx: number, dy: number): Pose {
  const { right, up } = axes(p);
  const h = heightAtTarget(p);
  const move = add(mul(right, -dx * h), mul(up, dy * h));
  return { ...p, position: add(p.position, move), target: add(p.target, move) };
}

/** Move closer (factor < 1) or away, keeping what is under the cursor in place. */
export function dolly(p: Pose, factor: number, ndc: Vec2 = [0, 0]): Pose {
  const r = ray(p, ndc);
  const anchor = add(r.origin, mul(r.direction, distance(p)));
  if (p.projection === "parallel") {
    const flat = add(anchor, mul(sub(p.target, anchor), factor));
    const move = sub(flat, p.target);
    return { ...p, height: p.height * factor, target: flat, position: add(p.position, move) };
  }
  return {
    ...p,
    position: add(anchor, mul(sub(p.position, anchor), factor)),
    target: add(anchor, mul(sub(p.target, anchor), factor)),
  };
}

/** Walk: meters along right, level forward, and world up. */
export function walk(p: Pose, right: number, forward: number, up: number): Pose {
  const { yaw } = turnOf(p);
  const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
  const move: Vec3 = [c * right - s * forward, s * right + c * forward, up];
  return { ...p, position: add(p.position, move), target: add(p.target, move) };
}

const nearest = (from: number, to: number) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** A view part of the way from a to b. Both should be perspective; `t` of 1 gives b's view without its roll. */
export function between(a: Pose, b: Pose, t: number): Pose {
  const [p, q] = [asPerspective(a), asPerspective(b)];
  if (p.projection !== "perspective" || q.projection !== "perspective") return b;
  const [u, v] = [turnOf(p), turnOf(q)];
  const turn = { yaw: mix(u.yaw, nearest(u.yaw, v.yaw), t), pitch: mix(u.pitch, v.pitch, t) };
  const d = Math.exp(mix(Math.log(distance(p)), Math.log(distance(q)), t));
  const lens: Pose = {
    ...p,
    fov_deg: mix(p.fov_deg, q.fov_deg, t),
    aspect: mix(p.aspect, q.aspect, t),
    shift: [mix(p.shift[0], q.shift[0], t), mix(p.shift[1], q.shift[1], t)],
  };
  return turned(lens, turn, mix3(p.target, q.target, t), d);
}

export type Standard = "top" | "front" | "right" | "back" | "left" | "corner";

/** Look at a box of the given center and radius from a standard direction. */
export function standardView(p: Pose, which: Standard, center: Vec3, radius: number): Pose {
  const D = 90 * RAD;
  const turns: Record<Standard, Turn> = {
    top: { yaw: 0, pitch: D },
    front: { yaw: 0, pitch: 0 },
    right: { yaw: D, pitch: 0 },
    back: { yaw: 2 * D, pitch: 0 },
    left: { yaw: -D, pitch: 0 },
    corner: { yaw: D / 2, pitch: 28 * RAD },
  };
  const h = halfHeight(p) * Math.min(1, p.aspect);
  if (p.projection === "perspective") {
    return turned({ ...p, shift: [0, 0] }, turns[which], center, radius / Math.sin(Math.atan(h)));
  }
  return turned({ ...p, shift: [0, 0], height: (2 * radius) / Math.min(1, p.aspect) }, turns[which], center, radius * 4);
}

/**
 * Moves a view along its own direction until a box fills it, edge to edge but for a margin.
 * `margin` is the part of the picture left free: left and right together, above, below.
 */
export function fillWith(p: Pose, min: Vec3, max: Vec3, margin = { x: 0.14, top: 0.1, bottom: 0.14 }): Pose {
  const { right, up, forward } = axes(p);
  const h = halfHeight(p);
  const persp = p.projection === "perspective";
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((i): Vec3 => [i & 1 ? max[0] : min[0], i & 2 ? max[1] : min[1], i & 4 ? max[2] : min[2]]);
  const center = mul(add(min, max), 0.5);
  const seen = corners.map((c) => sub(c, center)).map((c) => ({ x: dot(c, right), y: dot(c, up), z: dot(c, forward) }));
  // Slopes of the four sides of the free part of the picture. In a parallel view they are its half sizes.
  const [u, lo, hi] = [1 - margin.x, 1 - 2 * margin.bottom, 1 - 2 * margin.top];
  if (!persp) {
    const [x0, x1] = [Math.min(...seen.map((c) => c.x)), Math.max(...seen.map((c) => c.x))];
    const [y0, y1] = [Math.min(...seen.map((c) => c.y)), Math.max(...seen.map((c) => c.y))];
    const half = Math.max((x1 - x0) / 2 / (u * p.aspect), (y1 - y0) / (lo + hi), 1e-6);
    const target = add(center, add(mul(right, (x0 + x1) / 2), mul(up, y1 - half * hi)));
    return { ...p, target, position: sub(target, mul(forward, distance(p))), height: 2 * half };
  }
  // Each side of the picture is a plane through the eye. Push all four out to touch the box, and see where they meet.
  const [kx, ku, kd] = [h * p.aspect * u, h * hi, h * lo];
  const far = (f: (c: { x: number; y: number; z: number }) => number) => Math.max(...seen.map(f));
  const [r, l] = [far((c) => c.x / kx - c.z), far((c) => -c.x / kx - c.z)];
  const [t, b] = [far((c) => c.y / ku - c.z), far((c) => -c.y / kd - c.z)];
  const dx = (r + l) / 2;
  const dy = (t * ku + b * kd) / (ku + kd);
  const back = Math.max(dx, dy, 1e-6);
  const slide = add(mul(right, ((r - l) / 2) * kx), mul(up, ((t - back) * ku + (back - b) * kd) / 2));
  const target = add(center, slide);
  return { ...p, target, position: sub(target, mul(forward, back)) };
}

/**
 * Whether two views are so close that a new canvas was probably meant for the old one.
 * Thresholds are the brief's open question; tune them here.
 */
export const CLOSE = { move: 0.08, turn_deg: 6, zoom: 0.15 };

export function isClose(a: Pose, b: Pose): boolean {
  const [ha, hb] = [heightAtTarget(a), heightAtTarget(b)];
  const [fa, fb] = [axes(a).forward, axes(b).forward];
  if (dot(fa, fb) < Math.cos(CLOSE.turn_deg * RAD)) return false;
  if (a.projection === "parallel" || b.projection === "parallel") {
    if (a.projection !== b.projection) return false;
    const off = sub(a.position, b.position);
    const flat = sub(off, mul(fa, dot(off, fa)));
    return length(flat) < CLOSE.move * ha && Math.abs(Math.log(ha / hb)) < CLOSE.zoom;
  }
  const reach = Math.min(distance(a), distance(b));
  return (
    length(sub(a.position, b.position)) < CLOSE.move * reach &&
    Math.abs(Math.log(halfHeight(a) / halfHeight(b))) < CLOSE.zoom
  );
}

/* Hosts */

export interface Convention {
  up: "Y" | "Z";
  handedness: "right" | "left";
  /** Meters per host unit. */
  scale: number;
}

/** What a connector sends. Points and directions are in the host's own coordinates. */
export interface HostPose {
  position: Vec3;
  forward: Vec3;
  up: Vec3;
  projection: "perspective" | "parallel";
  fov_deg?: number;
  height?: number;
  aspect: number;
  shift?: Vec2;
  /** Distance to what the host orbits around, in host units. */
  distance?: number;
}

/**
 * Host axes to ours. Left-handed Y-up (Unity) and Z-up (Unreal) follow the mapping their
 * glTF exporters use, so an exported model and a streamed camera land in the same place.
 */
export function fromHost(c: Convention, v: Vec3): Vec3 {
  if (c.up === "Y") return c.handedness === "right" ? [v[0], -v[2], v[1]] : [-v[0], -v[2], v[1]];
  return c.handedness === "right" ? v : [v[0], -v[1], v[2]];
}

export function poseFromHost(c: Convention, h: HostPose): Pose {
  const position = mul(fromHost(c, h.position), c.scale);
  const forward = unit(fromHost(c, h.forward));
  const base = {
    position,
    target: add(position, mul(forward, (h.distance ?? 10 / c.scale) * c.scale)),
    up: unit(fromHost(c, h.up)),
    aspect: h.aspect,
    shift: h.shift ?? ([0, 0] as Vec2),
  };
  return h.projection === "perspective"
    ? { ...base, projection: "perspective", fov_deg: h.fov_deg ?? 50 }
    : { ...base, projection: "parallel", height: (h.height ?? 10) * c.scale };
}
