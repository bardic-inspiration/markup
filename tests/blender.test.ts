import { describe, expect, it } from "vitest";
import { fromNdc, type HostPose, poseFromHost, project } from "../src/core/camera.ts";
import type { Vec2, Vec3 } from "../src/core/model.ts";
import fixture from "./fixtures/blender-cameras.json";

/** Sketches only line up if our camera lands every point where the host's does. */
describe(`cameras from Blender ${fixture.blender}`, () => {
  it.each(fixture.cameras)("$name", ({ pose, size, points }) => {
    const ours = poseFromHost({ up: "Z", handedness: "right", scale: 1 }, pose as HostPose);
    for (const p of points) {
      const [x, y] = fromNdc(size as Vec2, project(ours, p.world as Vec3)!);
      expect(Math.hypot(x - p.pixel[0], y - p.pixel[1])).toBeLessThan(0.05);
    }
  });
});
