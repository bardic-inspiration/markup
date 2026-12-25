import { describe, expect, it } from "vitest";
import { add, axes, dot, fromNdc, length, mul, project, ray, sub, toNdc, unit } from "../src/core/camera.ts";
import { setSlide, wholeDrawing } from "../src/core/edit.ts";
import { merge } from "../src/core/merge.ts";
import { newCanvas, newProject, type Canvas, type Pose, type Vec2, type Vec3 } from "../src/core/model.ts";
import { Places } from "../src/core/place/keep.ts";
import { besideView, distanceOf, type Drag, dragged, inkAt, middleOf, railOf } from "../src/core/place/slide.ts";
import { persp, stroke } from "./helpers.ts";
import { LAYER, over, sightOf, sketched } from "./sketches.ts";

const WINDOW: Vec2 = [1600, 1000];
const ink = stroke(LAYER, [[700, 400], [900, 600]], { id: "ink" });
const canvas = (pose: Pose): Canvas => ({ ...newCanvas(newProject(), "View", [1600, 1000], pose), strokes: [ink] });

const front: Pose = { ...persp, position: [0, -20, 0], target: [0, 0, 0] };
const flat: Pose = { projection: "parallel", position: [0, -20, 0], target: [0, 0, 0], up: [0, 0, 1], height: 16, aspect: 1.6, shift: [0, 0] };
/** From the right, looking level: the sight lines of `front` run left to right. */
const side: Pose = { ...persp, position: [40, 0, 0], target: [0, 0, 0] };

/** Where the middle of the drawing shows in the window, at a distance. */
const screen = (c: Canvas, view: Pose, distance: number): Vec2 => fromNdc(WINDOW, project(view, railOf(c, "ink", distance).handle)!);
const drag = (c: Canvas, view: Pose, more: Partial<Drag> = {}): Drag => ({
  canvas: c,
  drawing: "ink",
  view,
  screen: WINDOW,
  from: screen(c, view, 20),
  distance: 20,
  computed: null,
  ...more,
});

describe.each([["perspective", front], ["parallel", flat]] as const)("dragging in %s", (_, pose) => {
  const c = canvas(pose);

  it("keeps the drawing under the pointer", () => {
    for (const to of [5, 14, 20, 33]) expect(dragged(drag(c, side), screen(c, side, to))).toBeCloseTo(to, 6);
  });

  it("moves by as much wherever it is grabbed", () => {
    const [a, b] = [screen(c, side, 20), screen(c, side, 25)];
    const d = drag(c, side, { from: [a[0], a[1] + 60] });
    expect(dragged(d, [b[0], b[1] + 60])).toBeCloseTo(25, 0);
  });

  it("goes by up and down when seen straight along the sight line", () => {
    const d = drag(c, pose, { from: [800, 500] });
    expect(dragged(d, [800, 500])).toBe(20);
    expect(dragged(d, [800, 400])!).toBeGreaterThan(20);
    expect(dragged(d, [800, 600])!).toBeLessThan(20);
    expect(dragged(d, [900, 500])).toBe(20);
  });

  it("stops lightly at the computed place", () => {
    const d = drag(c, side, { computed: 26 });
    const [x, y] = screen(c, side, 26);
    expect(dragged(d, [x + 3, y])).toBe(26);
    expect(dragged(d, [x + 30, y])).not.toBeCloseTo(26, 2);
    const straight = drag(c, pose, { from: [800, 500], computed: 20.05 });
    expect(dragged(straight, [800, 499])).toBe(20.05);
  });
});

it("stays in front of the eye in perspective, but not in a parallel view", () => {
  const at = (c: Canvas) => dragged(drag(c, side), [screen(c, side, 20)[0] - 700, 500]);
  expect(at(canvas(flat))!).toBeLessThan(0);
  const d = at(canvas(front));
  expect(d === null || d > 0).toBe(true);
});

it("goes at most 50 times nearer or farther in one drag, but any distance in a parallel view", () => {
  const far = (pose: Pose, dy: number) => dragged(drag(canvas(pose), pose, { from: [800, 500] }), [800, 500 + dy])!;
  expect(far(front, -1e6)).toBe(20 * 50);
  expect(far(front, 1e6)).toBe(20 / 50);
  expect(far(flat, -1e6)).toBeGreaterThan(20 * 50);
});

it("puts a plane around the ink, on the sight lines from the eye", () => {
  const c = canvas(front);
  const { corners, eyes, handle } = railOf(c, "ink", 30);
  expect(middleOf(c, "ink")).toEqual([800, 500]);
  for (const p of [...corners, handle]) expect(dot(sub(p, front.position), axes(front).forward)).toBeCloseTo(30);
  expect(eyes).toEqual([front.position, front.position, front.position, front.position]);
  const r = ray(front, toNdc(c.size, 800, 500));
  expect(length(sub(add(r.origin, mul(r.direction, 30)), handle))).toBeCloseTo(0);
});

it.each([
  ["a level view", front],
  ["a plan", { ...flat, position: [0, 0, 20] as Vec3, up: [0, 1, 0] as Vec3 }],
])("looks at %s from beside its sight lines, with all of the plane in sight", (_, pose) => {
  const c = canvas(pose);
  const view = besideView(c, "ink", 20, persp);
  const { corners } = railOf(c, "ink", 20);
  for (const p of corners) for (const v of project(view, p)!) expect(Math.abs(v)).toBeLessThan(1);
  const lean = dot(unit(axes(view).forward), axes(pose).forward);
  expect(Math.abs(lean)).toBeLessThan(0.7);
  // Dragging there goes by the sight line, not by up and down.
  const d = drag(c, view);
  expect(dragged(d, screen(c, view, 24))).toBeCloseTo(24, 4);
});

it("finds placed ink under a tap", () => {
  const strokes = [
    { id: "a", color: "#000000", points: [[-5, 0, 0], [5, 0, 0]] as Vec3[] },
    { id: "b", color: "#000000", points: [[0, 0, 4]] as Vec3[] },
  ];
  const at = (v: Vec3) => fromNdc(WINDOW, project(front, v)!);
  const [x, y] = at([2, 0, 0]);
  expect(inkAt(strokes, front, WINDOW, [x, y + 4], 10)).toBe("a");
  expect(inkAt(strokes, front, WINDOW, at([0, 0, 4]), 10)).toBe("b");
  expect(inkAt(strokes, front, WINDOW, [x, y + 40], 10)).toBeNull();
});

it("knows one whole drawing from part of one or two", () => {
  const c = { ...canvas(front), strokes: [ink, { ...ink, id: "more" }, { ...ink, id: "other", drawing: "other" }] };
  expect(wholeDrawing(c, new Set(["ink", "more"]))).toBe("ink");
  expect(wholeDrawing(c, new Set(["ink"]))).toBeNull();
  expect(wholeDrawing(c, new Set(["ink", "more", "other"]))).toBeNull();
  expect(wholeDrawing(c, new Set())).toBeNull();
});

describe("a distance set by hand", () => {
  const p = over(["View 11", "View 12", "View 13"].map(sketched));
  const places = new Places((c) => sightOf(c.name));
  places.finish(p, 1);
  const [c] = p.canvases;
  const placed = c.strokes.map((s) => s.drawing).find((d) => places.found.has(d))!;
  const computed = distanceOf(c.pose, places.found.get(placed)!);
  const slide = (distance: number | null, time: string) => ({ id: placed, distance, author: "A", time });

  it("is tried out without reading a canvas, and leaves what is saved alone", () => {
    const tried = places.tried(p, c.id, placed, computed + 3);
    expect(distanceOf(c.pose, tried.get(placed)!)).toBeCloseTo(computed + 3);
    expect(c.slides).toEqual([]);
    const slid = setSlide(p, c.id, slide(computed + 3, "2026-12-24T10:00:00Z"));
    expect(distanceOf(c.pose, places.tried(slid, c.id, placed, null).get(placed)!)).toBeCloseTo(computed);
  });

  it("is the one slide of its drawing", () => {
    const twice = setSlide(setSlide(p, c.id, slide(5, "2026-12-24T10:00:00Z")), c.id, slide(6, "2026-12-24T11:00:00Z"));
    expect(twice.canvases[0].slides).toEqual([slide(6, "2026-12-24T11:00:00Z")]);
  });

  it("stays reset when merged with an older copy", () => {
    const older = setSlide(p, c.id, slide(5, "2026-12-24T10:00:00Z"));
    const reset = setSlide(older, c.id, slide(null, "2026-12-24T11:00:00Z"));
    for (const [ours, theirs] of [[reset, older], [older, reset]]) {
      const m = merge({ project: ours, assets: new Map() }, { project: theirs, assets: new Map() });
      expect(m.bundle.project.canvases[0].slides).toEqual([slide(null, "2026-12-24T11:00:00Z")]);
    }
  });
});
