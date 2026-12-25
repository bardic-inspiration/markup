/** What the pointer does in draw mode. Each tool handles one press, from down to up. */

import type { App } from "../app.ts";
import * as edit from "../core/edit.ts";
import { directionAt, guidesFor, snapEnd, snapStroke } from "../core/guides.ts";
import { newId, type Note, now, type Stroke, type Vec2 } from "../core/model.ts";
import { noteHit } from "../core/notes.ts";
import { bounds, type Box } from "../ink/geometry.ts";
import { PenPath } from "../ink/pen.ts";
import { drawStrokes } from "./ink.ts";

export type ToolName = "pen" | "erase" | "select" | "note";

export interface Sample {
  /** Canvas pixels. */
  x: number;
  y: number;
  /** Null when the device has none. */
  pressure: number | null;
  time: number;
}

/** One press of the pointer. Drawing happens in canvas coordinates; `px` is one screen pixel there. */
export interface Press {
  move(samples: Sample[]): void;
  up(): void;
  cancel(): void;
  draw(ctx: CanvasRenderingContext2D, px: number): void;
}

/** How far a press may wander, on screen, and still be a tap. */
export const TAP = 5;

/** Eraser radius on screen. */
export const RUBBER = 11;

export function press(app: App, s: Sample, how: { erase: boolean; ruler: boolean }): Press {
  if (how.erase || app.tool === "erase") return new Erase(app, s);
  if (app.tool === "select" || app.tool === "note") {
    // With Select, only the pin is dragged: a press on the words can still begin a move or a lasso.
    const hit = noteAt(app, [s.x, s.y]);
    if (hit && (app.tool === "note" || hit.part === "pin")) return new Pin(app, s, hit.note, hit.part === "pin");
    if (app.tool === "note") return new Place(app, s);
    return grab(app, s) ? new Move(app, s) : new Lasso(app, s);
  }
  const guide = app.guides && app.canvas ? app.canvas.guides.findIndex((g) => near(g, s, app)) : -1;
  if (guide >= 0) return new DragGuide(app, guide);
  return app.ruler || how.ruler ? new Rule(app, s) : new Draw(app, s);
}

const near = (g: Vec2, s: Sample, app: App) => Math.hypot(g[0] - s.x, g[1] - s.y) * app.zoom.scale < 14;

function begin(app: App, straight: boolean): Omit<Stroke, "points"> {
  app.onStroke();
  const id = newId("s");
  return {
    id,
    // Its own until the pen lifts and `addStroke` settles it.
    drawing: id,
    layer: app.activeLayer.id,
    author: app.author.name ? app.author.id : "",
    time: now(),
    color: app.pen.color,
    // The weight is what the hand sees on screen, whatever the zoom.
    width: Math.round((app.pen.width / app.zoom.scale) * 1000) / 1000,
    line: app.pen.line,
    straight,
  };
}

class Draw implements Press {
  private path: PenPath;
  private stroke: Omit<Stroke, "points">;
  private start: number;

  private app: App;
  constructor(app: App, s: Sample) {
    this.app = app;
    this.stroke = begin(app, false);
    this.start = s.time;
    this.path = new PenPath({ unit: 1 / app.zoom.scale, sensitivity: app.config.pressure });
    this.move([s]);
  }
  move(samples: Sample[]) {
    for (const s of samples) this.path.add(s.x, s.y, s.pressure, s.time - this.start);
  }
  up() {
    let points = this.path.finish();
    const c = this.app.canvas;
    if (this.app.guides && c) points = snapStroke(points, guidesFor(c)) ?? points;
    this.app.edit((p, id) => edit.addStroke(p, id, { ...this.stroke, points }));
  }
  cancel() {}
  draw(ctx: CanvasRenderingContext2D) {
    drawStrokes(ctx, [{ ...this.stroke, points: this.path.points }]);
  }
}

class Rule implements Press {
  private stroke: Omit<Stroke, "points">;
  private end: Vec2;
  private from: Vec2;
  private start: number;
  private took = 0;
  private app: App;
  constructor(app: App, s: Sample) {
    this.app = app;
    this.stroke = begin(app, true);
    this.from = this.end = [s.x, s.y];
    this.start = s.time;
  }
  move(samples: Sample[]) {
    const s = samples[samples.length - 1];
    const c = this.app.canvas;
    this.took = s.time - this.start;
    this.end = (this.app.guides && c && snapEnd(this.from, [s.x, s.y], guidesFor(c))) || [s.x, s.y];
  }
  private made(): Stroke {
    const r = (n: number) => Math.round(n * 100) / 100;
    const points = [r(this.from[0]), r(this.from[1]), 0.5, 0, r(this.end[0]), r(this.end[1]), 0.5, Math.round(this.took)];
    return { ...this.stroke, points };
  }
  up() {
    if (Math.hypot(this.end[0] - this.from[0], this.end[1] - this.from[1]) * this.app.zoom.scale < 2) return;
    this.app.edit((p, id) => edit.addStroke(p, id, this.made()));
  }
  cancel() {}
  draw(ctx: CanvasRenderingContext2D) {
    drawStrokes(ctx, [this.made()]);
  }
}

class Erase implements Press {
  private at: Vec2;
  private app: App;
  constructor(app: App, s: Sample) {
    this.app = app;
    this.at = [s.x, s.y];
    app.store.hold();
    this.move([s]);
  }
  move(samples: Sample[]) {
    const r = RUBBER / this.app.zoom.scale;
    for (const s of samples) {
      // Fill the gaps between samples so a fast swipe doesn't skip.
      const steps = Math.max(1, Math.ceil(Math.hypot(s.x - this.at[0], s.y - this.at[1]) / r));
      const from = this.at;
      for (let i = 1; i <= steps; i++) {
        const at: Vec2 = [from[0] + ((s.x - from[0]) * i) / steps, from[1] + ((s.y - from[1]) * i) / steps];
        this.app.edit((p, id) => edit.erase(p, id, at, r, this.app.eraseWhole));
      }
      this.at = [s.x, s.y];
    }
  }
  up() {
    this.app.store.release(this.app.attached);
  }
  cancel() {
    this.up();
  }
  draw(ctx: CanvasRenderingContext2D, px: number) {
    drawRubber(ctx, this.at, px);
  }
}

export function drawRubber(ctx: CanvasRenderingContext2D, [x, y]: Vec2, px: number) {
  ctx.beginPath();
  ctx.arc(x, y, RUBBER * px, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255,255,255,0.7)";
  ctx.fill();
  ctx.lineWidth = px;
  ctx.strokeStyle = "#000";
  ctx.stroke();
}

/** Box around the selected strokes, or those of the drawing an open note is about. Or null. */
export function selectionBox(app: App): Box | null {
  const about = app.note?.note.drawing;
  const picked = app.canvas?.strokes.filter((s) => (app.note ? s.drawing === about : app.selection.has(s.id))) ?? [];
  if (!picked.length) return null;
  const all = picked.map((s) => ({ b: bounds(s.points), w: s.width }));
  return [
    Math.min(...all.map(({ b, w }) => b[0] - w)),
    Math.min(...all.map(({ b, w }) => b[1] - w)),
    Math.max(...all.map(({ b, w }) => b[2] + w)),
    Math.max(...all.map(({ b, w }) => b[3] + w)),
  ];
}

function grab(app: App, s: Sample): boolean {
  const b = selectionBox(app);
  const pad = 8 / app.zoom.scale;
  return !!b && s.x > b[0] - pad && s.x < b[2] + pad && s.y > b[1] - pad && s.y < b[3] + pad;
}

const wandered = (app: App, [x, y]: Vec2, to: Vec2) => Math.hypot(to[0] - x, to[1] - y) * app.zoom.scale >= TAP;

const noteAt = (app: App, at: Vec2) => app.canvas && noteHit(app.project, app.canvas, at, 9 / app.zoom.scale);

/** Opens the note whose words or pin were tapped, if any. */
function openAt(app: App, at: Vec2): boolean {
  const hit = noteAt(app, at);
  if (hit) app.openNote(hit.note.at, hit.note);
  return !!hit;
}

const pickAt = (app: App, selected: Set<string>, at: Vec2) =>
  app.canvas && edit.pick(app.project, app.canvas, selected, at, 6 / app.zoom.scale);

class Lasso implements Press {
  private loop: Vec2[];
  private app: App;
  constructor(app: App, s: Sample) {
    this.app = app;
    this.loop = [[s.x, s.y]];
    app.selection = new Set();
    app.repaint();
    app.refresh();
  }
  move(samples: Sample[]) {
    for (const s of samples) this.loop.push([s.x, s.y]);
  }
  up() {
    const c = this.app.canvas;
    if (!c) return;
    const [from] = this.loop;
    const tap = this.loop.every((at) => !wandered(this.app, from, at));
    if (tap && openAt(this.app, from)) return;
    const inside = tap ? new Set<string>() : edit.lasso(this.app.project, c, this.loop);
    // A tap, or a swipe across a line, picks the drawing it touched.
    this.app.selection = inside.size ? inside : (pickAt(this.app, new Set(), from) ?? inside);
    this.app.repaint();
    this.app.refresh();
  }
  cancel() {}
  draw(ctx: CanvasRenderingContext2D, px: number) {
    ctx.beginPath();
    for (const [x, y] of this.loop) ctx.lineTo(x, y);
    ctx.closePath();
    ctx.lineWidth = px;
    ctx.setLineDash([5 * px, 4 * px]);
    ctx.strokeStyle = "#000";
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

class Move implements Press {
  private from: Vec2;
  private by: Vec2 = [0, 0];
  private dragged = false;
  private app: App;
  constructor(app: App, s: Sample) {
    this.app = app;
    this.from = [s.x, s.y];
    app.store.hold();
  }
  move(samples: Sample[]) {
    const s = samples[samples.length - 1];
    this.dragged ||= wandered(this.app, this.from, [s.x, s.y]);
    if (!this.dragged) return;
    const next: Vec2 = [s.x - this.from[0], s.y - this.from[1]];
    const [dx, dy] = [next[0] - this.by[0], next[1] - this.by[1]];
    this.by = next;
    this.app.edit((p, id) => edit.moveStrokes(p, id, this.app.selection, dx, dy));
  }
  up() {
    this.cancel();
    if (this.dragged || openAt(this.app, this.from)) return;
    // A tap on what is selected picks within it.
    const picked = pickAt(this.app, this.app.selection, this.from);
    if (!picked) return;
    this.app.selection = picked;
    this.app.repaint();
    this.app.refresh();
  }
  cancel() {
    this.app.store.release(this.app.attached);
  }
  draw() {}
}

/** A press on bare canvas with the Note tool: a tap pins a new note there. */
class Place implements Press {
  private from: Vec2;
  private dragged = false;
  private app: App;
  constructor(app: App, s: Sample) {
    this.app = app;
    this.from = [s.x, s.y];
  }
  move(samples: Sample[]) {
    this.dragged ||= samples.some((s) => wandered(this.app, this.from, [s.x, s.y]));
  }
  up() {
    const c = this.app.canvas;
    const [x, y] = this.from;
    if (c && !this.dragged && x >= 0 && y >= 0 && x <= c.size[0] && y <= c.size[1]) this.app.openNote(this.from);
  }
  cancel() {}
  draw() {}
}

/** A press on a note: a tap opens it, and dragging its pin moves it. */
class Pin implements Press {
  private from: Vec2;
  private dragged = false;
  private app: App;
  private note: Note;
  private movable: boolean;
  constructor(app: App, s: Sample, note: Note, movable: boolean) {
    this.app = app;
    this.note = note;
    this.movable = movable;
    this.from = [s.x, s.y];
  }
  move(samples: Sample[]) {
    const s = samples[samples.length - 1];
    const c = this.app.canvas;
    const began = !this.dragged && wandered(this.app, this.from, [s.x, s.y]);
    this.dragged ||= began;
    if (!this.dragged || !this.movable || !c) return;
    if (began) {
      // Pulled off every drawing, the note goes on the active layer, so that one has to show.
      const layer = this.app.activeLayer;
      if (!layer.visible) this.app.show((p) => edit.showLayer(p, layer.id, true));
      this.app.store.hold();
    }
    const within = (v: number, most: number) => Math.min(most, Math.max(0, v));
    const to: Vec2 = [
      within(this.note.at[0] + s.x - this.from[0], c.size[0]),
      within(this.note.at[1] + s.y - this.from[1], c.size[1]),
    ];
    this.app.edit((p, id) => edit.moveNote(p, id, this.note.id, to, this.app.activeLayer.id));
  }
  up() {
    this.cancel();
    if (!this.dragged) this.app.openNote(this.note.at, this.note);
  }
  cancel() {
    this.app.store.release(this.app.attached);
  }
  draw() {}
}

class DragGuide implements Press {
  private app: App;
  private index: number;
  constructor(app: App, index: number) {
    this.app = app;
    this.index = index;
    app.store.hold();
  }
  move(samples: Sample[]) {
    const s = samples[samples.length - 1];
    this.app.edit((p, id) =>
      edit.setCanvas(p, id, (c) => ({
        ...c,
        guides: c.guides.map((g, i) => (i === this.index ? [Math.round(s.x), Math.round(s.y)] : g) as Vec2),
      })),
    );
  }
  up() {
    this.app.store.release(this.app.attached);
  }
  cancel() {
    this.up();
  }
  draw() {}
}

/** Light arms from the pen toward each vanishing point, like a T-square laid along the perspective. */
export function drawArms(ctx: CanvasRenderingContext2D, app: App, at: Vec2, px: number) {
  const c = app.canvas;
  if (!c) return;
  const reach = Math.hypot(...app.window) * px;
  ctx.lineWidth = px;
  ctx.strokeStyle = "rgba(0,0,0,0.22)";
  ctx.beginPath();
  for (const g of guidesFor(c)) {
    const d = directionAt(g, at);
    if (!d) continue;
    ctx.moveTo(at[0] - d[0] * reach, at[1] - d[1] * reach);
    ctx.lineTo(at[0] + d[0] * reach, at[1] + d[1] * reach);
  }
  ctx.stroke();
}

