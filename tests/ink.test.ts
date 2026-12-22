import { describe, expect, it } from "vitest";
import { guidesFor, horizon, snapEnd, snapStroke } from "../src/core/guides.ts";
import { newCanvas, newProject } from "../src/core/model.ts";
import { bounds, hits, lassoed, rubOut, simplify } from "../src/ink/geometry.ts";
import { outlines, pathData, pathLength, slice } from "../src/ink/outline.ts";
import { PenPath } from "../src/ink/pen.ts";
import { persp, stroke, wave } from "./helpers.ts";

const line = [0, 0, 0.5, 0, 100, 0, 0.5, 100];

describe("outlines", () => {
  it("draws at nominal width for middle pressure", () => {
    const flat = stroke("l", Array.from({ length: 40 }, (_, i) => [i * 5, 50, 0.5]), { width: 8 });
    const ys = outlines(flat)[0].map((p) => p[1]);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(8, 0);
  });
  it("gets heavier with pressure", () => {
    const tall = (p: number) => {
      const ys = outlines(stroke("l", Array.from({ length: 40 }, (_, i) => [i * 5, 50, p]), { width: 8 }))[0].map((q) => q[1]);
      return Math.max(...ys) - Math.min(...ys);
    };
    expect(tall(1)).toBeGreaterThan(tall(0.5) * 1.3);
    expect(tall(0.1)).toBeLessThan(tall(0.5) * 0.7);
  });
  it("breaks dashes and dots", () => {
    const s = { points: line, width: 2, straight: true };
    expect(outlines({ ...s, line: "dashed" })).toHaveLength(Math.ceil(100 / 24));
    expect(outlines({ ...s, line: "dotted" })).toHaveLength(17);
    expect(outlines({ ...s, line: "solid" })).toHaveLength(1);
  });
  it("draws a tap as a dot", () => {
    expect(pathData(outlines(stroke("l", [[5, 5]])))).toMatch(/^M.*Z$/);
  });
  it("slices by distance", () => {
    expect(slice(line, 20, 60)).toEqual([20, 0, 0.5, 20, 60, 0, 0.5, 60]);
    expect(pathLength(line)).toBe(100);
  });
});

describe("pen", () => {
  it("ends where the hand did", () => {
    const pen = new PenPath({ unit: 1, sensitivity: 1 });
    for (let i = 0; i <= 50; i++) pen.add(i * 4, i, 0.6, i * 8);
    const p = pen.finish();
    expect(p.slice(-4, -2)).toEqual([200, 50]);
    expect(p[0]).toBe(0);
    expect(p.length % 4).toBe(0);
  });
  it("invents weight for devices without pressure, and tapers the end", () => {
    const pen = new PenPath({ unit: 1, sensitivity: 1 });
    for (let i = 0; i <= 80; i++) pen.add(i * 4, 0, null, i * 8);
    const p = pen.finish().filter((_, i) => i % 4 === 2);
    expect(p.at(-1)!).toBeLessThan(p[Math.floor(p.length / 2)] * 0.6);
  });
  it("stores finer points when zoomed in", () => {
    const draw = (unit: number) => {
      const pen = new PenPath({ unit, sensitivity: 1 });
      for (let i = 0; i <= 100; i++) pen.add(i * 0.5, 0, 0.5, i * 8);
      return pen.finish().length;
    };
    expect(draw(0.1)).toBeGreaterThan(draw(1) * 2);
  });
});

describe("erasing", () => {
  it("splits a line around the disc", () => {
    const pieces = rubOut(line, 50, 0, 10)!;
    expect(pieces).toHaveLength(2);
    expect(bounds(pieces[0])).toEqual([0, 0, 40, 0]);
    expect(bounds(pieces[1])).toEqual([60, 0, 100, 0]);
    expect(pieces[1][3]).toBe(60);
  });
  it("trims ends, swallows short strokes and ignores misses", () => {
    expect(rubOut(line, 0, 0, 10)).toHaveLength(1);
    expect(rubOut(line, 50, 0, 80)).toEqual([]);
    expect(rubOut(line, 50, 30, 10)).toBeNull();
  });
  it("hits near a segment, not only at points", () => {
    expect(hits(line, 50, 4, 5)).toBe(true);
    expect(hits(line, 50, 6, 5)).toBe(false);
  });
});

it("simplifies within tolerance", () => {
  const pts = stroke("l", Array.from({ length: 400 }, (_, i) => [i, Math.sin(i / 40) * 30])).points;
  const few = simplify(pts, 0.5);
  expect(few.length).toBeLessThan(60);
  const flat = few.flatMap(([x, y]) => [x, y, 0, 0]);
  for (let i = 0; i < pts.length; i += 4) expect(hits(flat, pts[i], pts[i + 1], 0.501)).toBe(true);
  expect(simplify(line, 0.5)).toHaveLength(2);
});

it("lassoes what is mostly inside", () => {
  const box: [number, number][] = [[-5, -5], [60, -5], [60, 5], [-5, 5]];
  expect(lassoed(box, [0, 0, 0, 0, 20, 0, 0, 0, 90, 0, 0, 0])).toBe(true);
  expect(lassoed(box, [0, 0, 0, 0, 70, 0, 0, 0, 90, 0, 0, 0])).toBe(false);
});

describe("guides", () => {
  const c = newCanvas(newProject(), "View", [1440, 900], persp);
  it("finds the horizon and vanishing points of a pose", () => {
    const h = horizon(c)!;
    expect(h[0][1]).toBeCloseTo(h[1][1], 3); // Level camera roll, level horizon.
    const level = newCanvas(newProject(), "View", [1440, 900], { ...persp, target: [10, 0, 1.7] });
    expect(horizon(level)![0][1]).toBeCloseTo(450, 3);
    expect(guidesFor(c)).toHaveLength(3);
  });
  it("snaps to the nearest guide only when close", () => {
    const g = [{ along: [1, 0] as [number, number] }];
    expect(snapEnd([0, 0], [100, 5], g)).toEqual([100, 0]);
    expect(snapEnd([0, 0], [100, 40], g)).toBeNull();
  });
  it("lays near-straight strokes on the guide and leaves curves alone", () => {
    const g = [{ along: [1, 0] as [number, number] }];
    const flat = snapStroke(stroke("l", [[0, 0], [50, 3], [100, 4]]).points, g)!;
    expect([flat[1], flat[5], flat[9]]).toEqual([0, 0, 0]);
    expect(snapStroke(stroke("l", wave(0, 0)).points, g)).toBeNull();
  });
});
