import { describe, expect, it } from "vitest";
import {
  add,
  asParallel,
  asPerspective,
  axes,
  between,
  distance,
  dolly,
  fillWith,
  fitAspect,
  fromNdc,
  isClose,
  mul,
  orbit,
  pan,
  poseFromHost,
  project,
  projectionMatrix,
  ray,
  standardView,
  straighten,
  throughWindow,
  toNdc,
  viewMatrix,
  walk,
} from "../src/core/camera.ts";
import type { Pose, Vec2, Vec3 } from "../src/core/model.ts";
import { persp } from "./helpers.ts";

const near = (a: number[], b: number[], digits = 6) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], digits));
const shifted: Pose = { ...persp, shift: [0.2, -0.3] };
const plan: Pose = { projection: "parallel", position: [5, 6, 50], target: [5, 6, 0], up: [0, 1, 0], height: 20, aspect: 1.5, shift: [0, 0] };
const all: [string, Pose][] = [["perspective", persp], ["shifted", shifted], ["parallel", plan], ["shifted parallel", { ...plan, shift: [0.1, 0.4] }]];

const byMatrix = (p: Pose, v: Vec3) => {
  const apply = (m: number[], a: number[]) => [0, 1, 2, 3].map((r) => a.reduce((s, x, c) => s + m[c * 4 + r] * x, 0));
  const c = apply(projectionMatrix(p, 0.1, 1000), apply(viewMatrix(p), [...v, 1]));
  return [c[0] / c[3], c[1] / c[3]];
};

describe.each(all)("%s camera", (_, p) => {
  it("casts rays that project back to where they started", () => {
    for (const n of [[0, 0], [-0.8, 0.5], [1, -1]] as [number, number][]) {
      const r = ray(p, n);
      near(project(p, add(r.origin, mul(r.direction, 17)))!, n);
    }
  });
  it("agrees with its own matrices", () => {
    const r = ray(p, [0.3, -0.6]);
    const v = add(r.origin, mul(r.direction, 9));
    near(byMatrix(p, v), project(p, v)!);
  });
  it("keeps everything in view when the window changes shape", () => {
    for (const aspect of [0.7, 3]) {
      const q = fitAspect(p, aspect);
      for (const n of [[1, 1], [-1, -1]] as [number, number][]) {
        const r = ray(p, n);
        const [x, y] = project(q, add(r.origin, mul(r.direction, 5)))!;
        expect(Math.abs(x)).toBeLessThanOrEqual(1.000001);
        expect(Math.abs(y)).toBeLessThanOrEqual(1.000001);
      }
    }
  });
});

describe("navigation", () => {
  it("orbits through straight down without flipping", () => {
    let p = orbit(persp, 0, 9);
    near(axes(p).forward, [0, 0, -1]);
    const { right } = axes(p);
    p = orbit(p, 0, -0.3);
    near(axes(p).right, right);
    expect(distance(p)).toBeCloseTo(distance(persp));
  });
  it("pans the target with the cursor", () => {
    const q = pan(persp, 0.25, 0);
    near(project(q, persp.target)!, [(0.25 * 2) / persp.aspect, 0]);
  });
  it("zooms about the cursor in both projections", () => {
    for (const p of [persp, plan]) {
      const n: [number, number] = [0.4, 0.3];
      const r = ray(p, n);
      const anchor = add(r.origin, mul(r.direction, distance(p)));
      near(project(dolly(p, 0.5, n), anchor)!, n);
    }
  });
  it("walks level", () => {
    const q = walk(persp, 0, 3, 0);
    expect(q.position[2]).toBe(persp.position[2]);
    expect(q.position[1]).toBeGreaterThan(persp.position[1]);
  });
  it("swaps projection without changing what is seen at the target", () => {
    const q = asPerspective(plan);
    const edge: Vec3 = [plan.target[0] + 15, plan.target[1] + 10, 0];
    near(project(q, edge)!, project(plan, edge)!);
    expect(asParallel(q)).toMatchObject({ projection: "parallel" });
    near([(asParallel(q) as { height: number }).height], [20]);
  });
  it("flies from one view to another", () => {
    near(between(persp, plan, 0).position, persp.position);
    near(axes(between(persp, plan, 1)).forward, [0, 0, -1]);
  });
  it("frames a box from standard directions", () => {
    near(axes(standardView(persp, "top", [0, 0, 0], 5)).up, [0, 1, 0]);
    near(axes(standardView(persp, "front", [0, 0, 0], 5)).forward, [0, 1, 0]);
    near(axes(standardView(plan, "right", [0, 0, 0], 5)).forward, [-1, 0, 0]);
  });
});

it("spots near-duplicate views", () => {
  expect(isClose(persp, orbit(persp, 0.03, 0))).toBe(true);
  expect(isClose(persp, orbit(persp, 0.3, 0))).toBe(false);
  expect(isClose(persp, dolly(persp, 0.8))).toBe(false);
  expect(isClose(plan, pan(plan, 0.02, 0))).toBe(true);
  expect(isClose(plan, persp)).toBe(false);
});

it("reads cameras from hosts with other conventions", () => {
  // Unreal: left-handed, Z up, centimeters, X forward, Y right.
  const p = poseFromHost(
    { up: "Z", handedness: "left", scale: 0.01 },
    { position: [100, 200, 300], forward: [1, 0, 0], up: [0, 0, 1], projection: "perspective", fov_deg: 60, aspect: 2 },
  );
  near(p.position, [1, -2, 3]);
  near(axes(p).right, [0, -1, 0]); // Unreal's +Y, mirrored.
  // Unity: left-handed, Y up, Z forward, X right.
  const u = poseFromHost(
    { up: "Y", handedness: "left", scale: 1 },
    { position: [1, 2, 3], forward: [0, 0, 1], up: [0, 1, 0], projection: "perspective", fov_deg: 60, aspect: 2 },
  );
  near(u.position, [-1, -3, 2]);
  near(axes(u).right, [-1, 0, 0]);
});

it("maps canvas pixels and back", () => {
  near(fromNdc([1440, 900], toNdc([1440, 900], 200, 700)), [200, 700]);
});

it("looks through a window at a zoomed, panned canvas without shifting anything", () => {
  const size: [number, number] = [1440, 900];
  const window: [number, number] = [1000, 800];
  const zoom = { scale: 1.7, x: -300, y: -120 };
  for (const p of [persp, shifted, { ...plan, aspect: 1.6 }]) {
    const q = throughWindow(p, size, zoom, window);
    const at: [number, number] = [500, 333];
    const r = ray(p, toNdc(size, ...at));
    const world = add(r.origin, mul(r.direction, distance(p)));
    near(fromNdc(window, project(q, world)!), [at[0] * 1.7 - 300, at[1] * 1.7 - 120]);
  }
});

it("straightens a shifted lens around the middle of the picture", () => {
  const p = straighten(shifted);
  const r = ray(shifted, [0, 0]);
  near(project(p, add(r.origin, mul(r.direction, 5)))!, [0, 0]);
  expect(p.shift).toEqual([0, 0]);
});

describe("filling the window with a model", () => {
  const [min, max]: [Vec3, Vec3] = [[-44, -34, -3], [44, 34, 12]];
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((i): Vec3 => [i & 1 ? max[0] : min[0], i & 2 ? max[1] : min[1], i & 4 ? max[2] : min[2]]);
  const base = { position: [8, -10, 6] as Vec3, target: [0, 0, 0] as Vec3, up: [0, 0, 1] as Vec3, aspect: 1.6, shift: [0, 0] as Vec2 };
  const margin = { x: 0.14, top: 0.1, bottom: 0.2 };

  for (const start of [{ ...base, projection: "perspective", fov_deg: 32 }, { ...base, projection: "parallel", height: 10 }] as Pose[]) {
    for (const which of ["corner", "top", "front", "left"] as const) {
      it(`${start.projection} ${which}: everything shows, and two opposite sides touch`, () => {
        const v = fillWith(standardView(start, which, [0, 0, 4], 50), min, max, margin);
        const seen = corners.map((c) => project(v, c)!);
        const [x0, x1] = [Math.min(...seen.map((p) => p[0])), Math.max(...seen.map((p) => p[0]))];
        const [y0, y1] = [Math.min(...seen.map((p) => p[1])), Math.max(...seen.map((p) => p[1]))];
        const room = [x0 + 0.86, 0.86 - x1, y0 + 0.6, 0.8 - y1];
        for (const r of room) expect(r).toBeGreaterThan(-1e-6);
        expect(Math.min(Math.max(room[0], room[1]), Math.max(room[2], room[3]))).toBeLessThan(1e-6);
      });
    }
  }
});
