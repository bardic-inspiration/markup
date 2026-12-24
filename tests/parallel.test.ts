import { describe, expect, it } from "vitest";
import { add, asPerspective, axes, dot, fromNdc, length, mul, project, sub } from "../src/core/camera.ts";
import { newCanvas, newProject, type Canvas, type Pose, type Slide, type Vec2, type Vec3 } from "../src/core/model.ts";
import { type Place, read, settle, type Sight } from "../src/core/place/index.ts";
import { stroke } from "./helpers.ts";
import { LAYER, over, sightFrom, sketched } from "./sketches.ts";

const SIZE: Vec2 = [800, 500];
/** A corner of the library's roof, and a frame drawn up from it to the roof's edge. */
const CORNER: Vec3 = [-20, -9, 6.37];
const FRAME: Vec3[] = [CORNER, [-20, -9, 12], [-20, 3, 12], [-20, 3, 6.37]];

/** A parallel view from a compass direction and a height above the horizon, in degrees. */
function from(around: number, above: number, more: Partial<Pose> = {}, back = 100): Pose {
  const [a, e] = [around, above].map((d) => (d * Math.PI) / 180);
  const target: Vec3 = [-10, -3, 5];
  const way: Vec3 = [Math.cos(a) * Math.cos(e), Math.sin(a) * Math.cos(e), Math.sin(e)];
  return {
    projection: "parallel",
    target,
    position: add(target, mul(way, back)),
    up: above === 90 ? [0, 1, 0] : [0, 0, 1],
    height: 45,
    aspect: 1.6,
    shift: [0, 0],
    ...more,
  } as Pose;
}

const sights = new Map<string, Sight>();
function sight({ pose }: Canvas): Sight {
  const key = JSON.stringify(pose);
  if (!sights.has(key)) sights.set(key, sightFrom(pose, SIZE));
  return sights.get(key)!;
}
const place = (canvases: Canvas[], see = sight) => {
  const p = over(canvases);
  return settle(p, canvases.map((c) => read(p, c, see(c))));
};

/** Points between the corners of a path, 14 to a side. */
const SIDE = 14;
const between = (corners: Vec3[]): Vec3[] =>
  corners.flatMap((b, i) =>
    i ? Array.from({ length: SIDE }, (_, k) => add(corners[i - 1], mul(sub(b, corners[i - 1]), (k + 1) / SIDE))) : [b],
  );
/** A canvas on which these corners were drawn exactly where they are seen. */
const drawn = (pose: Pose, corners: Vec3[], id = "ink"): Canvas =>
  newCanvas(newProject(), "View", SIZE, pose, {
    id: `canvas-${id}`,
    name: id,
    strokes: [stroke(LAYER, between(corners).map((v) => fromNdc(SIZE, project(pose, v)!)), { id })],
  });
const inWorld = (q: Place) => q.strokes.flatMap((s) => s.points);
/** How far the farthest point is from where it was meant. */
const off = (q: Place, corners: Vec3[]) => {
  const meant = between(corners);
  return Math.max(...inWorld(q).map((v, i) => length(sub(v, meant[i]))));
};
const distanceOf = ({ pose }: Canvas, q: Place) =>
  dot(sub(mul(add(q.box.min, q.box.max), 0.5), pose.position), axes(pose).forward);

describe("a clean frame drawn up from a roof corner, in an axonometric view", () => {
  it.each<[string, Pose]>([
    ["from the south-west", from(225, 35)],
    ["from another side", from(200, 20)],
    ["zoomed out", from(225, 35, { height: 80 })],
    ["with lens shift", from(225, 35, { shift: [0.3, -0.25] })],
    ["with the eye inside the model", from(225, 35, {}, 1)],
    ["with the eye far away", from(225, 35, {}, 20_000)],
  ])("lands where it was drawn: %s", (_, pose) => {
    const q = place([drawn(pose, FRAME)]).get("ink")!;
    expect(q.how).toBe("edges");
    expect(off(q, FRAME)).toBeLessThan(0.2);
  });

  it("lands there in millimeters too", () => {
    const pose = from(225, 35);
    const c = drawn(pose, FRAME);
    const { edges, depth } = sight(c);
    const large = { ...pose, position: mul(pose.position, 1000), target: mul(pose.target, 1000), height: 45_000 } as Pose;
    const q = place([{ ...c, pose: large }], () => ({ edges: edges.map((v) => v * 1000), depth: (x, y) => depth(x, y) * 1000 })).get("ink")!;
    const meant = between(FRAME);
    for (const [i, v] of inWorld(q).entries()) expect(length(sub(mul(v, 1 / 1000), meant[i]))).toBeLessThan(0.2);
  });
});

describe("in plan", () => {
  const rectangle = (x: Vec2, y: Vec2): Vec3[] =>
    [[x[0], y[0]], [x[1], y[0]], [x[1], y[1]], [x[0], y[1]], [x[0], y[0]]].map(([u, v]) => [u, v, CORNER[2]]);

  it.each<[string, Pose]>([
    ["from straight above", from(270, 90)],
    ["with lens shift", from(270, 90, { shift: [-0.2, 0.3] })],
    ["not quite from above", from(270, 86)],
  ])("a rectangle on the roof lands at its height: %s", (_, pose) => {
    // One clear of every edge, one along the roof's.
    for (const corners of [rectangle([-19, -16], [-7, 3]), rectangle([-20, -14.5], [-9, 3])])
      expect(off(place([drawn(pose, corners)]).get("ink")!, corners)).toBeLessThan(0.2);
  });

  it("a line that starts on the roof's edge lands on its top, not at the foot of the wall below", () => {
    const corners: Vec3[] = [[-20, -5, 6.37], [-16, -5, 6.37], [-16, 3, 6.37], [-20, 3, 6.37]];
    const q = place([drawn(from(270, 90), corners)]).get("ink")!;
    expect(q.how).toBe("edges");
    expect(off(q, corners)).toBeLessThan(0.2);
  });
});

describe("a perspective and a parallel view of the same frame", () => {
  // In the air over the roof, touching no edge of the model in either view. A slide holds it in one.
  const AIR: Vec3[] = [[-19, -7, 20], [-19, -7, 26], [-19, 3, 26], [-19, 3, 20]];
  const parallel = from(225, 10);
  const perspective = asPerspective(from(200, 20), 40);
  it.each<[string, Pose, Pose]>([
    ["the parallel one leans on the perspective one", perspective, parallel],
    ["the perspective one leans on the parallel one", parallel, perspective],
  ])("support each other: %s", (_, first, second) => {
    const meant = AIR.map((v) => dot(sub(v, first.position), axes(first).forward));
    const known = drawn(first, AIR, "known");
    const distance = (Math.min(...meant) + Math.max(...meant)) / 2;
    const slide: Slide = { id: "known", distance, author: "", time: "2026-12-24T12:00:00Z" };
    const held = { ...known, slides: [slide] };
    const other = drawn(second, AIR, "other");
    expect(place([other]).get("other")?.lines ?? []).toEqual([]);
    const both = place([held, other]);
    expect(both.get("other")!.how).toBe("views");
    expect(off(both.get("other")!, AIR)).toBeLessThan(0.2);
  });

  it("agree when the model holds both", () => {
    const both = place([drawn(parallel, FRAME, "a"), drawn(perspective, FRAME, "b")]);
    for (const id of ["a", "b"]) expect(off(both.get(id)!, FRAME)).toBeLessThan(0.2);
  });
});

it("stands a drawing that isn't lines on what is under it, facing the view", () => {
  const { pose } = sketched("View 1");
  const c = { ...sketched("View 1"), pose: { ...from(0, 0), ...pose, projection: "parallel", height: 12 } as Pose };
  const see = sightFrom(c.pose, c.size);
  const got = [...place([c], () => see).values()].filter((q) => q.how === "ground");
  expect(got.length).toBeGreaterThan(0);
  const { forward } = axes(c.pose);
  for (const q of got) {
    expect(q.plane!.normal[2]).toBe(0);
    expect(dot(q.plane!.normal, forward)).toBeCloseTo(-Math.hypot(forward[0], forward[1]));
    for (const v of inWorld(q)) expect(Math.abs(dot(sub(v, q.plane!.point), q.plane!.normal))).toBeLessThan(1e-6);
  }
});

describe("a slide in a parallel view", () => {
  const flat: Vec3[] = [[-19, -7, 6.37], [-16, -7, 6.37], [-16, 3, 6.37], [-19, 3, 6.37], [-19, -7, 6.37]];
  const AIR = FRAME.map((v) => add(v, [0, 0, 30]));
  it.each<[string, string | undefined, Canvas]>([
    ["placed by lines", "edges", drawn(from(225, 35), FRAME)],
    ["placed by the surface under it", "ground", drawn(from(270, 90), flat)],
    ["not placed", undefined, drawn(from(225, 0, { height: 120 }), AIR)],
  ])("moves a drawing without changing its size: %s", (_, how, c) => {
    const before = place([c]).get("ink");
    expect(before?.how).toBe(how);
    // Such a view shows what is beside and behind its eye, too.
    const got = [140, 60, 0, -30].map((distance) => {
      const slide: Slide = { id: "ink", distance, author: "", time: "2026-12-24T12:00:00Z" };
      const q = place([{ ...c, slides: [slide] }]).get("ink")!;
      expect([q.how, q.support]).toEqual(["hand", 1]);
      expect(Math.abs(distanceOf(c, q) - distance)).toBeLessThan(1e-3);
      return { distance, q };
    });
    const first = before ? { distance: distanceOf(c, before), q: before } : got[0];
    const { forward } = axes(c.pose);
    for (const { distance, q } of got) {
      const move = mul(forward, distance - first.distance);
      inWorld(q).forEach((v, i) => expect(length(sub(v, add(inWorld(first.q)[i], move)))).toBeLessThan(1e-6));
    }
  });
});
