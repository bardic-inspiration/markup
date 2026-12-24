/** What `FORMAT.md` tells an agent to do with a view's camera, done as written. */
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { fromNdc, project } from "../src/core/camera.ts";
import { addStroke } from "../src/core/edit.ts";
import { exportProject } from "../src/core/export/index.ts";
import { newCanvas, newProject, type Pose, type Vec2, type Vec3 } from "../src/core/model.ts";
import chairCopy from "../examples/chair.markup/FORMAT.md?raw";
import libraryCopy from "../examples/library.markup/FORMAT.md?raw";
import FORMAT from "../schema/FORMAT.md?raw";
import fixture from "./fixtures/blender-cameras.json";
import { persp, raster, stroke, wave } from "./helpers.ts";

const plan: Pose = { projection: "parallel", position: [5, 6, 50], target: [5, 6, 0], up: [0, 1, 0], height: 20, aspect: 1.6, shift: [0, 0] };
const poses: [string, Pose][] = [
  ["perspective", persp],
  ["shifted perspective", { ...persp, shift: [0.2, -0.3] }],
  ["parallel", plan],
  ["shifted parallel", { ...plan, shift: [0.1, 0.4] }],
];

it.each(poses)("three.js, set up from an exported %s view, lands points where Markup does", async (_, pose) => {
  const empty = newProject("Cameras");
  const size: Vec2 = [1600, 1000];
  const canvas = newCanvas(empty, "View", size, pose);
  const p = addStroke({ ...empty, canvases: [canvas] }, canvas.id, stroke(empty.layers[0].id, wave(100, 100)));
  const { files } = await exportProject({ project: p, assets: new Map() }, { formats: ["json"] }, raster);
  const { view_matrix, projection_matrix } = JSON.parse(new TextDecoder().decode(files.get("markup.json"))).views[0].camera;

  const camera = new THREE.Camera();
  camera.matrixAutoUpdate = false;
  camera.matrixWorldInverse.fromArray(view_matrix);
  camera.matrixWorld.copy(camera.matrixWorldInverse).invert();
  camera.matrix.copy(camera.matrixWorld);
  camera.projectionMatrix.fromArray(projection_matrix);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  // What a renderer does before drawing, in a scene or out of one.
  new THREE.Scene().add(camera).updateMatrixWorld(true);

  for (const point of [[10, 0, 4], [3, 8, -2], [14, -5, 9]] as Vec3[]) {
    const seen = new THREE.Vector3(...point).project(camera);
    const [x, y] = fromNdc(size, [seen.x, seen.y]);
    const [ox, oy] = fromNdc(size, project(pose, point)!);
    expect(Math.hypot(x - ox, y - oy)).toBeLessThan(0.01);
  }
});

/** What `tests/fixtures.blender.py` made each camera with: lens or ortho scale, then shift. */
const MADE: Record<string, [number, Vec2]> = {
  "eye level": [35, [0, 0]],
  "two-point, shifted up": [24, [0, 0.25]],
  "long lens, portrait": [120, [0.1, -0.05]],
  rolled: [50, [0, 0]],
  plan: [40, [0, 0]],
  "axonometric, shifted": [30, [0.2, 0.1]],
};

describe("the Blender formulas", () => {
  it.each(fixture.cameras)("give back what Blender made the $name camera with", ({ name, pose }) => {
    const [size, shift] = MADE[name];
    const a = pose.aspect;
    if (pose.projection === "perspective") {
      const angle = 2 * Math.atan(Math.tan((pose.fov_deg! * Math.PI) / 360) * Math.max(1, a));
      // Blender's sensor is 36 mm along the longer side.
      expect(36 / 2 / Math.tan(angle / 2)).toBeCloseTo(size, 3);
    } else {
      expect(pose.height! * Math.max(1, a)).toBeCloseTo(size, 3);
    }
    expect((pose.shift[0] * Math.min(1, a)) / 2).toBeCloseTo(shift[0], 5);
    expect((pose.shift[1] * Math.min(1, 1 / a)) / 2).toBeCloseTo(shift[1], 5);
  });
});

it("is the description the examples carry", () => {
  expect(chairCopy).toBe(FORMAT);
  expect(libraryCopy).toBe(FORMAT);
});
