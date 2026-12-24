/** The plane a drawing is moved by, its sight lines back to the eye it was drawn from, and how far it is. */

import type { App } from "../app.ts";
import { axes, dot, fromNdc, mix, project, sub } from "../core/camera.ts";
import type { Vec2, Vec3 } from "../core/model.ts";
import { within } from "../ink/geometry.ts";
import { BLUE } from "./frames.ts";

/** The handle's radius, and how near it a press takes hold. */
const HANDLE = 9;
const GRIP = 24;

/** Where a point shows in the window, or null behind the camera. */
function screen(app: App, v: Vec3): Vec2 | null {
  const n = project(app.camera, v);
  return n && fromNdc(app.window, n);
}

/** A line in the world, cut off where it passes behind the camera. */
function segment(app: App, a: Vec3, b: Vec3): [Vec2, Vec2] | null {
  const { camera } = app;
  if (camera.projection === "perspective") {
    const depth = (v: Vec3) => dot(sub(v, camera.position), axes(camera).forward);
    const [u, w, near] = [depth(a), depth(b), 1e-3];
    if (u < near && w < near) return null;
    const cut = (t: number): Vec3 => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
    if (u < near) a = cut((near - u) / (w - u));
    else if (w < near) b = cut((near - u) / (w - u));
  }
  const [p, q] = [screen(app, a), screen(app, b)];
  return p && q ? [p, q] : null;
}

/** Whether a press at a point takes hold of the plane being moved. */
export function onPlane(app: App, [x, y]: Vec2): boolean {
  const rail = app.mode === "camera" ? app.nudged()?.rail : null;
  if (!rail) return false;
  const handle = screen(app, rail.handle);
  if (handle && Math.hypot(handle[0] - x, handle[1] - y) <= GRIP) return true;
  const corners = rail.corners.map((v) => screen(app, v));
  return corners.every((p) => p !== null) && within(corners, x, y);
}

export function drawNudge(ctx: CanvasRenderingContext2D, app: App) {
  const shown = app.nudged();
  if (!shown) return;
  const { corners, eyes, handle } = shown.rail;
  const line = (a: Vec3, b: Vec3) => {
    const s = segment(app, a, b);
    if (!s) return;
    ctx.moveTo(...s[0]);
    ctx.lineTo(...s[1]);
  };

  ctx.save();
  ctx.lineWidth = 0.75;
  ctx.strokeStyle = `rgba(${BLUE}, 0.7)`;
  ctx.beginPath();
  corners.forEach((c, i) => line(eyes[i], c));
  ctx.stroke();

  const outline = corners.map((v) => screen(app, v));
  ctx.beginPath();
  if (outline.every((p) => p !== null)) {
    for (const p of outline) ctx.lineTo(...p);
    ctx.closePath();
    ctx.fillStyle = `rgba(${BLUE}, 0.08)`;
    ctx.fill();
  } else corners.forEach((c, i) => line(c, corners[(i + 1) % 4]));
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = `rgb(${BLUE})`;
  ctx.stroke();

  const at = screen(app, handle);
  if (at) {
    const [x, y] = at;
    ctx.beginPath();
    ctx.arc(x, y, HANDLE, 0, Math.PI * 2);
    ctx.fillStyle = "#fff";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.stroke();

    const { distance } = shown;
    const label = `${distance.toFixed(Math.abs(distance) < 10 ? 2 : 1)} ${app.project.units}`;
    ctx.font = "500 13.5px 'Host Grotesk Variable', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const wide = ctx.measureText(label).width + 20;
    ctx.fillStyle = "#000";
    ctx.fillRect(x - wide / 2, y + 18, wide, 26);
    ctx.fillStyle = "#fff";
    ctx.fillText(label, x, y + 31.5);
  }
  ctx.restore();
}
