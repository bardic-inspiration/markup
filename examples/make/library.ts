/**
 * The architecture example: a small library around a round court, on a contour model of
 * its site. A colonnade carries a thin roof; the reading room lies across it as a finned
 * bar and reaches out over the steps.
 */

import type * as THREE from "three";
import { seeded } from "../../src/ink/hand.ts";
import { along, box, circle, copies, figure, type P2, type P3, rect, slab, tree } from "./solids.ts";

/** Site edges. */
const SITE = { x0: -44, x1: 44, y0: -34, y1: 34 };
const CONTOUR = 0.55;

/** Floor of the hall. */
export const FLOOR = 1.05;
export const HALL = { x: -20, y: -9, w: 36, d: 24 };
/** The court lies two steps below the hall. */
export const COURT = { x: 5.5, y: 3.5, r: 6, floor: (FLOOR * 5) / 7 };
const EAVES = FLOOR + 4.9;
const ROOF = 0.42;
export const BAR = { x: -14.5, y: -20, w: 8.4, d: 33, z: EAVES + ROOF + 0.55, h: 4.3 };

/** Card layers stepping up the hill behind the building and down to the water in front. */
function ground(): THREE.Object3D[] {
  const { x0, x1, y0, y1 } = SITE;
  const xs = along(x0, x1, 0.8);
  const out: THREE.Object3D[] = [];
  // Down: each layer is cut back along the shore.
  const shore = (x: number, k: number) =>
    -27.5 + 5.2 * Math.sin(x / 13 - 1.1) + 1.6 * Math.sin(x / 5.5) * 0.35 + 9.5 / (1 + Math.exp(-(x - 19) / 5)) - k * (1.5 + 0.7 * Math.sin(x / 17 + 2));
  const below = 4;
  out.push(box([x0, y0, -(below + 1.6) * CONTOUR], [x1 - x0, y1 - y0, 1.6 * CONTOUR]));
  for (let k = below; k >= 1; k--) {
    const edge = xs.map((x): P2 => [x, Math.max(y0, shore(x, k - 1))]);
    out.push(slab([...edge, [x1, y1], [x0, y1]], -k * CONTOUR, CONTOUR));
  }
  // Up: the hill wraps round behind the hall.
  const hill = (x: number, k: number) =>
    19.2 - 14 / (1 + Math.exp((x + 31) / 3.4)) + 1.8 * Math.sin(x / 9 + 0.6) * (0.3 + k * 0.09) + k * (1.25 + 0.55 * Math.sin(x / 15 - 0.8)) + 5 / (1 + Math.exp(-(x - 24) / 4));
  for (let k = 0; k < 11; k++) {
    const edge = xs.map((x): P2 => [x, Math.min(y1, hill(x, k))]);
    const first = edge.findIndex((p) => p[1] < y1);
    if (first < 0) break;
    const last = edge.findLastIndex((p) => p[1] < y1);
    const cut = edge.slice(Math.max(0, first - 1), last + 2);
    out.push(slab([...cut, [cut[cut.length - 1][0], y1], [cut[0][0], y1]].filter((p, i, a) => !i || p[0] !== a[i - 1][0] || p[1] !== a[i - 1][1]) as P2[], k * CONTOUR, CONTOUR));
  }
  return out;
}

function hall(): THREE.Object3D[] {
  const { x, y, w, d } = HALL;
  const court = circle(COURT.x, COURT.y, COURT.r);
  const out: THREE.Object3D[] = [];
  // Terrace, with steps the full width of the front.
  const [tx, ty, tw, td] = [x - 2.4, y - 2.4, w + 4.8, d + 4.8];
  const steps = 7;
  for (let i = 0; i < steps; i++) {
    const h = FLOOR / steps;
    const out0 = (steps - 1 - i) * 0.42;
    out.push(slab(rect(tx, ty - out0, tw, td + out0), i * h, h, i > steps - 3 ? [court] : []));
  }
  // Roof: a thin plate with the court cut out, and round rooflights over the stacks.
  const lights: P2[] = [[-2.6, -5.6], [1.4, -5.6], [5.4, -5.6], [9.4, -5.6], [13, -5.6], [-2.6, 12.2], [13, 12.2]];
  out.push(slab(rect(x, y, w, d), EAVES, ROOF, [court, ...lights.map(([a, b]) => circle(a, b, 0.85, 40))]));
  for (const [a, b] of lights) out.push(slab(circle(a, b, 1.0, 40), EAVES + ROOF, 0.5, [circle(a, b, 0.85, 40)]));
  out.push(slab(circle(COURT.x, COURT.y, COURT.r + 0.18), EAVES + ROOF, 0.22, [court]));

  // Colonnade: blades set edge-on, close enough to read as a veil.
  const blade = box([-0.09, -0.26, 0], [0.18, 0.52, EAVES - FLOOR]);
  const side = 1.2;
  const inset = 0.32;
  out.push(...copies(blade, along(x + 0.2, x + w - 0.2, side).flatMap((bx) => [{ at: [bx, y + inset, FLOOR] as P3 }, { at: [bx, y + d - inset, FLOOR] as P3 }])));
  out.push(...copies(blade, along(y + 1.4, y + d - 1.4, side).flatMap((by) => [{ at: [x + inset, by, FLOOR] as P3, turn: Math.PI / 2 }, { at: [x + w - inset, by, FLOOR] as P3, turn: Math.PI / 2 }])));

  // Glass line: slim mullions with a sill and head, broken where you walk in.
  const [gx, gy, gw, gd] = [x + 3.4, y + 3.4, w - 6.8, d - 6.8];
  const mull = box([-0.035, -0.06, 0], [0.07, 0.12, EAVES - FLOOR]);
  const door = (v: number) => v > 1.5 && v < 6.5;
  out.push(...copies(mull, along(gx, gx + gw, 1.8).filter((v) => !door(v)).flatMap((v) => [{ at: [v, gy, FLOOR] as P3 }, { at: [v, gy + gd, FLOOR] as P3 }])));
  out.push(...copies(mull, along(gy, gy + gd, 1.8).flatMap((v) => [{ at: [gx, v, FLOOR] as P3, turn: Math.PI / 2 }, { at: [gx + gw, v, FLOOR] as P3, turn: Math.PI / 2 }])));
  for (const [z, h] of [[FLOOR, 0.12], [FLOOR + 2.7, 0.07]] as const) {
    out.push(box([gx, gy - 0.05, z], [1.5 - gx, 0.1, h]), box([6.5, gy - 0.05, z], [gx + gw - 6.5, 0.1, h]), box([gx, gy + gd - 0.05, z], [gw, 0.1, h]));
    out.push(box([gx - 0.05, gy, z], [0.1, gd, h]), box([gx + gw - 0.05, gy, z], [0.1, gd, h]));
  }
  // The court's own ring of slender posts.
  const post = slab(circle(0, 0, 0.075, 16), 0, EAVES - FLOOR);
  out.push(...copies(post, circle(COURT.x, COURT.y, COURT.r + 0.7, 30).map(([a, b]) => ({ at: [a, b, FLOOR] as P3 }))));

  // Solid rooms, two of them carrying the bar.
  out.push(box([-13.2, -4.4, FLOOR], [5.8, 5.4, EAVES - FLOOR]), box([-13.2, 5, FLOOR], [5.8, 5.6, EAVES - FLOOR]));
  out.push(box([13, 7, FLOOR], [0.35, 4.6, EAVES - FLOOR]));
  // Bookcases.
  const stack = box([0, 0, 0], [0.55, 4.4, 2.2]);
  out.push(...copies(stack, [-5.4, -3.9, -2.4].map((sx) => ({ at: [sx, 0.6, FLOOR] as P3 }))));
  // A round bench about the tree.
  out.push(slab(circle(COURT.x, COURT.y, 2.3, 60), COURT.floor, 0.42, [circle(COURT.x, COURT.y, 1.75, 60)]));
  return out;
}

function bar(): THREE.Object3D[] {
  const { x, y, w, d, z, h } = BAR;
  const [t, reveal] = [0.3, 1.5];
  const out: THREE.Object3D[] = [];
  // A tube, open at both ends, with the glass set well back.
  out.push(box([x, y, z], [w, d, t]), box([x, y, z + h - t], [w, d, t]));
  out.push(box([x + 0.42, y + reveal, z + t], [w - 0.84, d - 2 * reveal, h - 2 * t]));
  for (const side of [x, x + w - 0.42]) out.push(box([side, y, z + t], [0.42, 0.16, h - 2 * t]), box([side, y + d - 0.16, z + t], [0.42, 0.16, h - 2 * t]));
  const fin = box([-0.21, -0.04, 0], [0.42, 0.08, h - 2 * t]);
  out.push(...copies(fin, along(y + 0.5, y + d - 0.5, 0.46).flatMap((v) => [{ at: [x + 0.21, v, z + t] as P3 }, { at: [x + w - 0.21, v, z + t] as P3 }])));
  // The end window: three lights and a transom.
  const g = [y + reveal - 0.1, z + t] as const;
  for (const m of [w / 3, (2 * w) / 3]) out.push(box([x + m - 0.05, g[0] - 0.02, g[1]], [0.1, 0.14, h - 2 * t]));
  // Where it meets the roof below.
  out.push(box([-13.2, -4.4, EAVES + ROOF], [5.8, 5.4, 0.55]), box([-13.2, 5, EAVES + ROOF], [5.8, 5.6, 0.55]));
  // One blade wall holds up the long reach.
  out.push(box([x + w / 2 - 0.2, y + 2.6, 0], [0.4, 3.6, z]));
  // Rooflights.
  for (const v of [3, 9.5, 16, 22.5]) out.push(box([x + 2, y + v + 1.5, z + h], [w - 4, 2.6, 0.45]));
  return out;
}

/** Decking out over the water. */
function jetty(): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  const [x, y0, y1] = [22.5, -33, -13.6];
  out.push(...copies(box([0, 0, 0], [2.6, 0.26, 0.1]), along(y0, y1 - 0.26, 0.3).map((y) => ({ at: [x, y, 0.12] as P3 }))));
  out.push(box([x + 0.2, y0, -0.06], [0.16, y1 - y0, 0.18]), box([x + 2.24, y0, -0.06], [0.16, y1 - y0, 0.18]));
  out.push(...copies(box([-0.09, -0.09, -2.2], [0.18, 0.18, 2.3]), along(y0 + 0.6, y1 - 5, 2.7).flatMap((y) => [{ at: [x + 0.28, y, 0] as P3 }, { at: [x + 2.32, y, 0] as P3 }])));
  return out;
}

export const COURT_TREE: P3 = [COURT.x, COURT.y, COURT.floor];
export const TREES: { at: P3; kind: number; scale: number; turn: number }[] = (
  [
    [27.5, -5, 0, 1.05], [33, -9.5, 0, 0.9], [31, 2.5, 0, 1.15], [38.5, -3, 0, 1], [36.5, 7.5, 0, 0.85], [25.5, 9, 0, 0.9],
    [-29.5, -17, 0, 1.1], [-35.5, -12, 0, 0.95], [-31, -24, 0, 0.85], [-39, -21, 0, 1], [-27, -9.5, 0, 0.8],
    [-34, 21, 8, 1], [-24, 29, 7, 1.1], [-11, 27.5, 4, 0.95], [2, 30.5, 6, 1.05], [14, 28, 3, 0.9], [29, 29.5, 1, 1], [-40, 11, 6, 0.9], [38, 24, 0, 1.1],
  ] as const
).map(([x, y, level, scale], i) => ({ at: [x, y, level * CONTOUR] as P3, kind: i % 4, scale, turn: i * 2.4 }));

export const PEOPLE: { at: P3; turn: number; kind: number }[] = [
  { at: [1.4, -14.8, 0], turn: 0.3, kind: 0 }, { at: [2.3, -15.1, 0], turn: 0.1, kind: 1 }, { at: [23.6, -24, 0.22], turn: 1.2, kind: 1 },
  { at: [10.5, -7.4, FLOOR], turn: 0.7, kind: 0 }, { at: [-17.6, -10.4, FLOOR], turn: 0.2, kind: 1 }, { at: [14.4, -10.6, FLOOR], turn: -0.4, kind: 0 },
  { at: [8.8, 1, COURT.floor], turn: 0.9, kind: 0 }, { at: [26.2, -11.2, 0], turn: 1.4, kind: 0 }, { at: [27.1, -11, 0], turn: 1.1, kind: 1 }, { at: [-23.5, -14.2, 0], turn: 1, kind: 1 },
];

export function library(): THREE.Object3D[] {
  const random = seeded(11);
  const trees = [8.6, 9.4, 7.8, 8.9].map((h) => tree(h, random));
  const people = [figure(0.02), figure(0.14)];
  return [
    ...ground(), ...hall(), ...bar(), ...jetty(),
    ...trees.flatMap((t, k) => copies(t, TREES.filter((p) => p.kind === k))),
    ...copies(tree(7.4, seeded(5)), [{ at: COURT_TREE }]),
    ...people.flatMap((f, k) => copies(f, PEOPLE.filter((p) => p.kind === k))),
  ];
}
