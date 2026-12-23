/** The product example: a cantilever armchair, one loop of steel tube with channel-stitched leather slung in it. */

import type * as THREE from "three";
import { bend, flow, type P3, sheet, slab, circle, tube } from "./solids.ts";

const TUBE = 0.0125;
/** Half the width between the side tubes. */
export const HALF = 0.27;
export const SEAT = 0.455;
/** The side of the frame: back, seat, the big front curve, and the runner on the floor. */
export const BACK: { foot: [number, number]; head: [number, number] } = { foot: [0.2, SEAT], head: [0.36, 0.86] };
const FRONT = -0.2;

function side(x: number): P3[] {
  const r = (SEAT - TUBE) / 2;
  const arc = Array.from({ length: 25 }, (_, i): P3 => {
    const a = Math.PI / 2 + (i / 24) * Math.PI;
    return [x, FRONT + Math.cos(a) * r * 1.12, TUBE + r + Math.sin(a) * r];
  });
  return [[x, BACK.head[0], BACK.head[1]], [x, BACK.foot[0], BACK.foot[1]], ...arc, [x, 0.3, TUBE]];
}

/** A sling between the side tubes: padded channels running across, hanging a little in the middle. */
function sling(from: [number, number], to: [number, number], sag: number, channels: number): THREE.Object3D[] {
  const [dy, dz] = [to[0] - from[0], to[1] - from[1]];
  const l = Math.hypot(dy, dz);
  /** Out of the sling's upper face. */
  const [ny, nz] = [-dz / l, dy / l];
  const out: THREE.Object3D[] = [];
  const PAD = 0.017;
  const point = (u: number, v: number, off: number): P3 => {
    const x = (u * 2 - 1) * (HALF - 0.004);
    const hang = -sag * (1 - (u * 2 - 1) ** 2);
    return [x, from[0] + dy * v + ny * (hang + off), from[1] + dz * v + nz * (hang + off)];
  };
  const soft = (u: number) => Math.min(1, (1 - Math.abs(u * 2 - 1)) * 9) ** 0.5;
  for (let i = 0; i < channels; i++) {
    for (const face of [1, -0.45]) {
      out.push(sheet((u, v) => point(u, (i + v) / channels, face * (0.003 + PAD * Math.sin(Math.PI * v) ** 0.55 * soft(u))), 22, 8));
    }
  }
  // Leather wraps each tube.
  for (const x of [-HALF, HALF]) {
    const wrap = Array.from({ length: 5 }, (_, i): P3 => [x, from[0] + (dy * i) / 4, from[1] + (dz * i) / 4]);
    out.push(tube(wrap, TUBE + 0.0045));
  }
  return out;
}

export function chair(): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  const right = side(HALF);
  const left = side(-HALF).reverse();
  out.push(tube(bend([...right, ...left], 0.06, true), TUBE, true));
  // Arms: from the back, forward and down into the front curve.
  for (const s of [1, -1]) {
    const x = s * HALF;
    const o = s * 0.052;
    const reach = [[x, 0.302, 0.713], [x + o * 0.75, 0.272, 0.704], [x + o, 0.22, 0.697], [x + o, 0, 0.68], [x + o, -0.2, 0.664], [x + o, -0.31, 0.622], [x + o * 0.8, -0.375, 0.52], [x + o * 0.2, -0.401, 0.4], [x, -0.404, 0.35]] as P3[];
    out.push(tube(flow(reach, 60), TUBE * 0.86));
    const pad = Array.from({ length: 26 }, (_, i): P3 => [x + o, 0.2 - i * 0.0148, 0.6955 - i * 0.0012]);
    out.push(tube(pad, 0.0195));
    for (const end of [pad[0], pad[25]]) out.push(tube([[end[0], end[1] - 0.003, end[2]], [end[0], end[1] + 0.003, end[2]]], 0.021));
  }
  // Stretchers under the seat, and glides.
  for (const y of [-0.17, 0.14]) out.push(tube(Array.from({ length: 12 }, (_, i): P3 => [-HALF + (i * 2 * HALF) / 11, y, SEAT - 0.045 * Math.sin((i / 11) * Math.PI) ** 0.5]), 0.007));
  const glide = (x: number, y: number) => slab(circle(x, y, 0.016, 28), 0, 0.006);
  out.push(...[HALF, -HALF].flatMap((x) => [glide(x, 0.2), glide(x, -0.12)]));

  out.push(...sling([-0.2, SEAT + 0.004], [0.15, SEAT + 0.004], 0.02, 8));
  const up = (t: number): [number, number] => [BACK.foot[0] + (BACK.head[0] - BACK.foot[0]) * t, BACK.foot[1] + (BACK.head[1] - BACK.foot[1]) * t];
  out.push(...sling(up(0.27), up(0.93), 0.026, 7));
  return out;
}
