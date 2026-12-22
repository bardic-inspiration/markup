/** Paints the window: the scene below, then ink, frames and guides on two clear layers above it. */

import type { App } from "../app.ts";
import { fromNdc, project, frame } from "../core/camera.ts";
import { guidesFor, horizon } from "../core/guides.ts";
import { type Canvas, stacked, type Vec2 } from "../core/model.ts";
import { GRAPHITE } from "../scene/raster.ts";
import { drawFrame } from "./frames.ts";
import { drawStrokes, drawWarped, warp } from "./ink.ts";
import { drawArms, drawRubber, type Press, selectionBox } from "./tools.ts";

export class View {
  private app: App;
  private ink: CanvasRenderingContext2D;
  private live: CanvasRenderingContext2D;
  private scene: HTMLCanvasElement;
  private due = 0;
  private full = true;
  /** The press in progress, drawn on the top layer. */
  press: Press | null = null;
  /** Pointer position in the window while it hovers, or null. */
  cursor: Vec2 | null = null;

  constructor(app: App, scene: HTMLCanvasElement, ink: HTMLCanvasElement, live: HTMLCanvasElement) {
    this.app = app;
    this.scene = scene;
    this.ink = ink.getContext("2d")!;
    // The top layer is redrawn under the pen, so it skips the compositor's queue where it can.
    this.live = live.getContext("2d", { desynchronized: true })!;
    app.repaint = () => this.request(true);
  }

  request(full: boolean) {
    this.full ||= full;
    this.due ||= requestAnimationFrame(() => {
      this.due = 0;
      if (this.full) this.paint();
      this.full = false;
      this.paintLive();
    });
  }

  private clear(ctx: CanvasRenderingContext2D) {
    const k = devicePixelRatio;
    const [w, h] = this.app.window.map((v) => Math.max(1, Math.round(v * k)));
    if (ctx.canvas.width !== w || ctx.canvas.height !== h) [ctx.canvas.width, ctx.canvas.height] = [w, h];
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.setTransform(k, 0, 0, k, 0, 0);
  }

  /** Switch to canvas coordinates. */
  private enter(ctx: CanvasRenderingContext2D) {
    const { scale, x, y } = this.app.zoom;
    const k = devicePixelRatio;
    ctx.setTransform(scale * k, 0, 0, scale * k, x * k, y * k);
  }
  private leave(ctx: CanvasRenderingContext2D) {
    const k = devicePixelRatio;
    ctx.setTransform(k, 0, 0, k, 0, 0);
  }

  private paint() {
    const { app, ink } = this;
    this.clear(ink);
    const c = app.canvas;
    const flat = app.sheet !== null;
    this.scene.style.visibility = flat && app.mode === "draw" ? "hidden" : "visible";
    if (!flat || app.mode === "camera") app.stage.show(app.shot());
    if (c) this.paintCanvas(c);
    else this.paintSketch(false);
    if (app.mode === "camera") this.paintFrames();
  }

  private paintSketch(zoomed: boolean) {
    const lines = this.app.sketchLines();
    if (!lines) return;
    if (zoomed) this.enter(this.ink);
    this.ink.fillStyle = GRAPHITE;
    this.ink.fill(lines.crease);
    this.ink.fill(lines.outline);
    this.leave(this.ink);
  }

  /** The canvas we are on: its sheet or view, its ink, and the edge of the paper. */
  private paintCanvas(c: Canvas) {
    const { app, ink } = this;
    const { sheet } = app;
    const [w, h] = c.size;
    if (sheet) {
      this.enter(ink);
      app.sheetView.draw(ink, sheet);
      this.leave(ink);
    } else this.paintSketch(true);

    const twin = app.offer && app.project.canvases.find((x) => x.id === app.offer);
    ink.save();
    this.enter(ink);
    ink.beginPath();
    ink.rect(0, 0, w, h);
    ink.clip();
    if (twin) {
      ink.save();
      ink.globalAlpha = 0.16;
      ink.scale(w / twin.size[0], h / twin.size[1]);
      drawStrokes(ink, stacked(app.project, twin));
      ink.restore();
    }
    drawStrokes(ink, stacked(app.project, c));
    ink.restore();

    if (app.mode === "draw") this.paintEdges(w, h, sheet !== null);
  }

  /** Off the canvas is dimmed; its corners get trim marks, as on a printed sheet. */
  private paintEdges(w: number, h: number, sheet: boolean) {
    const { app, ink } = this;
    const { scale, x, y } = app.zoom;
    const [W, H] = app.window;
    const [r, b] = [x + w * scale, y + h * scale];
    if (x <= 0.5 && y <= 0.5 && r >= W - 0.5 && b >= H - 0.5) return;
    if (!sheet) {
      ink.fillStyle = "rgba(255,255,255,0.82)";
      ink.beginPath();
      ink.rect(0, 0, W, H);
      ink.rect(x, y, r - x, b - y);
      ink.fill("evenodd");
    }
    const crisp = (v: number) => Math.round(v) + 0.5;
    const [l, t, rr, bb] = [crisp(x), crisp(y), crisp(r), crisp(b)];
    ink.lineWidth = 1;
    ink.strokeStyle = "rgba(0,0,0,0.16)";
    ink.strokeRect(l, t, rr - l, bb - t);
    ink.strokeStyle = "#000";
    ink.beginPath();
    const [gap, mark] = [6, 14];
    for (const [cx, sx] of [[l, -1], [rr, 1]]) {
      for (const [cy, sy] of [[t, -1], [bb, 1]]) {
        ink.moveTo(cx + sx * gap, cy);
        ink.lineTo(cx + sx * (gap + mark), cy);
        ink.moveTo(cx, cy + sy * gap);
        ink.lineTo(cx, cy + sy * (gap + mark));
      }
    }
    ink.stroke();
  }

  private paintFrames() {
    const { app, ink } = this;
    const frames = app.frames();
    for (const f of frames.sort((a, b) => b.area - a.area)) {
      const on = f.canvas.id === app.hover;
      if (f.canvas.id === app.attached) continue;
      if (on) {
        ink.save();
        ink.globalAlpha = 0.9;
        // Sheets in space already carry their ink.
        if (!f.canvas.base) drawWarped(ink, stacked(app.project, f.canvas), warp(f.canvas.size, f.corners));
        ink.restore();
      }
      drawFrame(ink, f, on);
      if (on) this.paintLabel(f.canvas.name, f.centre);
    }
  }

  private paintLabel(name: string, [x, y]: Vec2) {
    const { ink } = this;
    ink.font = "400 13px 'Zen Kaku Gothic New', sans-serif";
    ink.textAlign = "center";
    ink.lineWidth = 4;
    ink.lineJoin = "round";
    ink.strokeStyle = "#fff";
    ink.strokeText(name, x, y + 32);
    ink.fillStyle = "#000";
    ink.fillText(name, x, y + 32);
  }

  /* The top layer */

  private paintLive() {
    const { app, live } = this;
    this.clear(live);
    const c = app.canvas;
    if (app.mode !== "draw" || !c) return;
    const px = 1 / app.zoom.scale;
    if (app.guides) this.paintGuides(c, px);
    this.enter(live);
    const at = this.cursor && ([(this.cursor[0] - app.zoom.x) * px, (this.cursor[1] - app.zoom.y) * px] as Vec2);
    if (app.guides && at && app.tool === "pen") drawArms(live, app, at, px);
    if (this.press) {
      live.save();
      live.beginPath();
      live.rect(0, 0, ...c.size);
      live.clip();
      this.press.draw(live, px);
      live.restore();
    } else if (app.tool === "erase" && at) drawRubber(live, at, px);
    const box = selectionBox(app);
    if (box) {
      const pad = 6 * px;
      live.lineWidth = px;
      live.strokeStyle = "#000";
      live.setLineDash([5 * px, 4 * px]);
      live.strokeRect(box[0] - pad, box[1] - pad, box[2] - box[0] + 2 * pad, box[3] - box[1] + 2 * pad);
      live.setLineDash([]);
    }
    this.leave(live);
  }

  /** Horizon, ground grid and vanishing points. Kept faint: they are for lining up with, not looking at. */
  private paintGuides(c: Canvas, px: number) {
    const { live } = this;
    this.enter(live);
    live.lineWidth = px;
    live.strokeStyle = "rgba(0,0,0,0.10)";
    live.beginPath();
    for (const [a, b] of groundGrid(c)) {
      live.moveTo(...a);
      live.lineTo(...b);
    }
    live.stroke();

    const level = horizon(c);
    if (level) {
      const [[ax, ay], [bx, by]] = level;
      const l = Math.hypot(bx - ax, by - ay) || 1;
      const far = 1e5;
      const [ux, uy] = [((bx - ax) / l) * far, ((by - ay) / l) * far];
      live.strokeStyle = "rgba(0,0,0,0.35)";
      live.beginPath();
      live.moveTo(ax - ux, ay - uy);
      live.lineTo(ax + ux, ay + uy);
      live.stroke();
    }
    live.strokeStyle = "#000";
    for (const g of guidesFor(c)) {
      if (!("at" in g)) continue;
      const placed = c.guides.length > 0;
      const r = (placed ? 6 : 3.5) * px;
      live.beginPath();
      live.arc(...g.at, r, 0, Math.PI * 2);
      live.moveTo(g.at[0] - r * 2, g.at[1]);
      live.lineTo(g.at[0] + r * 2, g.at[1]);
      live.moveTo(g.at[0], g.at[1] - r * 2);
      live.lineTo(g.at[0], g.at[1] + r * 2);
      if (placed) {
        live.fillStyle = "#fff";
        live.fill();
      }
      live.stroke();
    }
    this.leave(live);
  }
}

/** Lines on the ground plane around where the view looks, in canvas pixels. */
function groundGrid(c: Canvas): [Vec2, Vec2][] {
  if (c.base || c.guides.length || c.pose.projection === "parallel") return [];
  const [x, y] = c.pose.target;
  const reach = Math.hypot(...frame(c.pose, 1)[0].map((v, i) => v - c.pose.position[i])) * 20;
  const step = 10 ** Math.round(Math.log10(reach / 12));
  const [cx, cy] = [Math.round(x / step) * step, Math.round(y / step) * step];
  const out: [Vec2, Vec2][] = [];
  const at = (px: number, py: number) => {
    const n = project(c.pose, [px, py, 0]);
    return n && fromNdc(c.size, n);
  };
  const N = 10;
  for (let i = -N; i <= N; i++) {
    for (let j = -N; j < N; j++) {
      const pairs = [
        [at(cx + i * step, cy + j * step), at(cx + i * step, cy + (j + 1) * step)],
        [at(cx + j * step, cy + i * step), at(cx + (j + 1) * step, cy + i * step)],
      ];
      for (const [a, b] of pairs) if (a && b && Math.hypot(a[0] - b[0], a[1] - b[1]) < 4000) out.push([a, b]);
    }
  }
  return out;
}
