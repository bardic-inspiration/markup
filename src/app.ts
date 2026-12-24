/** The running app: what is open, where you are looking, and what the pen does. */

import { type Frame, frameAt, markerAt, placeFrame } from "./canvas/frames.ts";
import { layNotes, NOTE_SIZE, type ShownNote, shownNoteAt } from "./canvas/notes.ts";
import type { ToolName } from "./canvas/tools.ts";
import { type Command, count, type Host, isZip, mergeNews, type Result, run } from "./core/commands.ts";
import {
  add,
  asParallel,
  asPerspective,
  between,
  distance,
  fillWith,
  fitAspect,
  isClose,
  mul,
  ray,
  type Standard,
  standardView,
  straighten,
  throughWindow,
  toNdc,
  type Zoom,
} from "./core/camera.ts";
import * as edit from "./core/edit.ts";
import type { ExportRequest } from "./core/export/index.ts";
import { exportProject } from "./core/export/index.ts";
import { slug } from "./core/export/select.ts";
import { allIds, type Bundle, type Files, folderFiles, readZip, withRemovals } from "./core/format.ts";
import { merge } from "./core/merge.ts";
import { about, noteSpots, shownNotes } from "./core/notes.ts";
import {
  type Author,
  type Canvas,
  type Display,
  isEmpty,
  isSheet,
  type Layer,
  type Linetype,
  type Model,
  newCanvas,
  newId,
  newProject,
  type Note,
  now,
  paperScale,
  type Pose,
  type Project,
  type Sheet,
  stacked,
  type Stroke,
  type Vec2,
} from "./core/model.ts";
import { type Place } from "./core/place/index.ts";
import { placedInk, Places, tally } from "./core/place/keep.ts";
import { besideView, distanceOf, type Drag, dragged, inkAt, middleOf, railOf } from "./core/place/slide.ts";
import { Store } from "./core/store.ts";
import { Contents, serialOf, SheetView } from "./scene/contents.ts";
import { extension, MODEL_TYPES, usualUp } from "./scene/models.ts";
import { makeRaster, PREVIEW } from "./scene/raster.ts";
import { IMAGE_TYPES, pdfPages, readImage } from "./scene/sheets.ts";
import { sketchView } from "./scene/sketch.ts";
import { type Shot, Stage } from "./scene/stage.ts";
import { type Config, loadConfig, saveConfig } from "./shell/config.ts";
import { type HostCamera, startLink } from "./shell/link.ts";
import type { Opened, Picked, Shell } from "./shell/shell.ts";

export type Mode = "draw" | "camera";

export interface Prompts {
  /** Asks with buttons; resolves to the chosen one's value, or null when dismissed. */
  ask(title: string, body: string, buttons: { value: string; label: string }[]): Promise<string | null>;
  say(message: string): void;
}

/** The note being typed. */
export interface OpenNote {
  canvas: string;
  /** Not in the project yet. */
  unmade: boolean;
  /** As it will be kept. The field writes its text here. */
  note: Note;
}

/** A drawing being moved nearer or farther. */
export interface Nudge {
  canvas: string;
  drawing: string;
  /** The mode it was asked for in, which Done goes back to. */
  from: Mode;
  /** Where a drawing that isn't placed is taken to be. */
  start: number;
  /** What would be placed, while that differs from what is. */
  preview: Map<string, Place> | null;
  drag: Drag | null;
}

/** How near a tap has to be to placed ink, in screen pixels. */
const REACH = 10;

/** How long a view has to be still before the slow, good drawing starts. */
const STILL_MS = 110;
const FLIGHT_MS = 520;
/** How long the offer to add to a nearby canvas stays up. */
const OFFER_MS = 6000;
/** Where a frame hangs between its camera (0) and the model (1). */
const STANDOFF = 0.28;
const BLANK: Vec2 = [1600, 1000];
/** Room around a sheet for the interface. */
const MARGIN = { x: 72, top: 76, bottom: 96 };

const explain = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class App {
  readonly shell: Shell;
  readonly store: Store;
  readonly stage: Stage;
  readonly sheetView = new SheetView();
  config: Config;
  contents: Contents;
  prompts: Prompts = { ask: async () => null, say: () => {} };
  /** Something on screen is out of date. */
  repaint = () => {};
  /** Something in the interface is out of date. */
  refresh = () => {};

  window: Vec2 = [1, 1];
  mode: Mode = "draw";
  /** The canvas you are on: open in draw mode, or arrived at in camera mode. */
  attached: string | null = null;
  camera: Pose;
  /** The projection you move around in. */
  lens: Pose["projection"] = "perspective";
  zoom: Zoom = { scale: 1, x: 0, y: 0 };

  tool: ToolName = "pen";
  ruler = false;
  guides = false;
  /** Whether placed ink shows in the model. */
  inkInModel = true;
  eraseWhole = false;
  pen: { color: string; width: number; line: Linetype };
  author: Author;
  layer = "";
  selection = new Set<string>();
  note: OpenNote | null = null;
  nudge: Nudge | null = null;
  hover: string | null = null;
  /** An older canvas very close to the new one, offered instead of it. */
  offer: string | null = null;
  busy = 0;
  /** A line is being drawn, or something dragged. */
  pressing = false;

  /** The connected host, and whether our view follows its camera. */
  link: { source: string; last: HostCamera | null; follow: boolean } | null = null;

  path: string | null = null;
  private saved: Project;
  private savedIds = new Set<string>();
  private assets: Files = new Map();
  private previews = new WeakMap<Canvas, { key: string; bytes: Uint8Array }>();
  private fresh: string | null = null;
  private offerTimer = 0;
  private stillTimer = 0;
  private flight = 0;
  private depths = new Map<string, { key: string; depth: number }>();
  private placing = this.newPlacing();
  private surfaces = new Map<string, { key: string; depth: number | null }>();
  private lines: { key: string; lines: Path2D; hatch: Path2D } | null = null;

  constructor(shell: Shell, stage: Stage, config: Config) {
    this.shell = shell;
    this.stage = stage;
    this.config = config;
    this.store = new Store(newProject("Untitled", config.palette));
    this.saved = this.store.project;
    this.contents = this.newContents();
    this.camera = fallbackCamera();
    this.pen = { color: config.author.color, width: config.width, line: "solid" };
    this.author = config.author;
    this.store.subscribe(() => this.onProject());
    this.startBlank();
  }

  static async start(shell: Shell, stage: Stage): Promise<App> {
    return new App(shell, stage, await loadConfig(shell));
  }

  get project() {
    return this.store.project;
  }
  get canvas(): Canvas | null {
    return edit.findCanvas(this.project, this.attached);
  }
  get sheet(): Sheet | null {
    const b = this.project.bases.find((x) => x.id === this.canvas?.base);
    return b && isSheet(b) ? b : null;
  }
  get activeLayer(): Layer {
    return this.project.layers.find((l) => l.id === this.layer) ?? this.project.layers[this.project.layers.length - 1];
  }
  get hasModels() {
    return this.project.bases.some((b) => b.kind === "model");
  }
  get unsaved() {
    const { bases, canvases } = this.project;
    const untouched = !this.path && bases.every((b) => b.kind === "blank") && canvases.every(isEmpty);
    return this.project !== this.saved && !untouched;
  }
  /** What draw mode will open from here. */
  get destination(): string {
    return this.canvas?.name ?? "New view";
  }

  private newContents() {
    return new Contents(this.stage, this.assets, (problem) => this.prompts.say(problem));
  }

  private newPlacing() {
    return new Places((c) => this.stage.sight(c.pose, c.size));
  }

  private async during<T>(work: () => Promise<T>): Promise<T | undefined> {
    this.busy++;
    this.refresh();
    try {
      return await work();
    } catch (e) {
      this.prompts.say(explain(e));
      return undefined;
    } finally {
      this.busy--;
      this.refresh();
    }
  }

  /* Project changes */

  private onProject() {
    const p = this.project;
    if (this.attached && !edit.findCanvas(p, this.attached)) {
      // Undo took away the canvas we were on. Stay where it was, looking around.
      this.attached = null;
      this.fresh = null;
      this.mode = "camera";
    }
    if (!p.layers.some((l) => l.id === this.layer)) this.layer = p.layers[p.layers.length - 1].id;
    const ids = new Set(this.canvas?.strokes.map((s) => s.id));
    this.selection = new Set([...this.selection].filter((id) => ids.has(id)));
    // A note that was taken away while open closes.
    const open = this.note;
    if (open) {
      const c = edit.findCanvas(p, open.canvas);
      if (!c || (!open.unmade && !c.notes.some((n) => n.id === open.note.id))) this.note = null;
    }
    if (this.nudge) this.freshenNudge();
    this.syncContents();
    this.changed();
  }

  private syncContents() {
    const { version } = this.contents;
    void this.contents.sync(this.project, this.mode === "camera" || (!this.hasModels && !this.sheet)).then(() => {
      if (version !== this.contents.version) this.lines = null;
      this.moved();
    });
  }

  private changed() {
    this.repaint();
    this.refresh();
  }

  /** Change the drawing on the open canvas. One undo step. */
  edit(change: (p: Project, canvas: string) => Project) {
    const id = this.attached;
    if (id) this.store.apply((p) => change(p, id), id);
  }

  /** Change how things are shown. Not undone. */
  show(change: (p: Project) => Project) {
    this.store.apply(change, null, false);
  }

  undo = () => this.follow(this.store.undo());
  redo = () => this.follow(this.store.redo());
  private follow(canvas: string | null | undefined) {
    // A distance undone shows where you are.
    if (canvas === this.nudge?.canvas) return;
    if (canvas && canvas !== this.attached && edit.findCanvas(this.project, canvas)) this.goTo(canvas);
  }

  /* Views */

  /** The view settled or changed: draw it, and start the slow work once it is still. */
  moved() {
    this.repaint();
    clearTimeout(this.stillTimer);
    this.stillTimer = window.setTimeout(() => this.onStill(), STILL_MS);
  }

  private onStill() {
    if (this.flight) return;
    this.stage.settle();
    if (this.mode === "camera" && this.hasModels) this.findHidden();
    if (this.sketching && !this.sketchLines()) {
      const [pose, size] = this.view();
      const l = sketchView(this.stage.edges(), this.stage.curves(), pose, size, this.stage.survey(pose, size));
      this.lines = { key: this.viewKey(), lines: new Path2D(l.lines), hatch: new Path2D(l.hatch) };
      this.repaint();
    }
    const [s, c] = [this.sheet, this.canvas];
    if (s && c) {
      const { scale, x, y } = this.zoom;
      const visible: [number, number, number, number] = [-x / scale, -y / scale, this.window[0] / scale, this.window[1] / scale];
      void this.sheetView
        .sharpen(this.contents.painter, s, visible, scale * devicePixelRatio, this.repaint)
        .catch((e) => this.prompts.say(explain(e)));
    }
    this.stillTimer = window.setTimeout(this.locate);
  }

  /* Ink in the model */

  /** Works out where drawings are, a canvas at a time, so a pen or a moving view can come between. */
  private locate = () => {
    const before = this.placing.found;
    // It would hold up the line being drawn.
    const due = this.pressing || this.placing.step(this.project, this.contents.version);
    if (due) this.stillTimer = window.setTimeout(this.locate, this.pressing ? STILL_MS : 0);
    if (this.placing.found !== before) this.changed();
  };

  /** Where drawings are in the model, as last worked out. Those missing aren't placed. */
  places(): Map<string, Place> {
    return this.nudge?.preview ?? this.placing.found;
  }

  /** How many of the open view's drawings are placed. Null where there is nothing to say. */
  tally() {
    const c = this.canvas;
    if (!c || c.base || !this.hasModels) return null;
    const t = tally(this.project, this.places(), c);
    return t.all ? t : null;
  }

  toggleInk() {
    this.inkInModel = !this.inkInModel;
    this.changed();
  }

  /* Nearer or farther */

  /** Whether the selection is one drawing that could be moved. */
  get nudgeable(): string | null {
    const c = this.canvas;
    return c && !c.base && this.hasModels ? edit.wholeDrawing(c, this.selection) : null;
  }

  /** Swings to the side of a drawing and lets its plane be dragged. */
  startNudge(canvas: string, drawing: string) {
    const from = this.mode;
    this.closeNote();
    this.placing.finish(this.project, this.contents.version);
    const c = edit.findCanvas(this.project, canvas);
    if (!c || !this.placing.canPlace(canvas)) {
      this.prompts.say("The model has no sharp edges to place drawings by.");
      return;
    }
    const placed = this.placing.found.get(drawing);
    // Failing that, as far as what the model shows behind it, or else as what the view looks at.
    const behind = placed ? 0 : this.stage.sight(c.pose, c.size).depth(...middleOf(c, drawing));
    const start = placed ? distanceOf(c.pose, placed) : Number.isFinite(behind) ? behind : distance(c.pose);

    if (from === "draw") this.leaveCanvas();
    this.mode = "camera";
    this.hover = null;
    if (this.link) this.link.follow = false;
    this.nudge = { canvas, drawing, from, start, preview: null, drag: null };
    this.freshenNudge();
    this.fly(besideView(c, drawing, start, this.camera));
    this.syncContents();
    this.refresh();
  }

  /** Brings the drawing's place up to date with the project, or lets go of a drawing that is gone. */
  private freshenNudge() {
    const n = this.nudge!;
    const c = edit.findCanvas(this.project, n.canvas);
    if (!c?.strokes.some((s) => s.drawing === n.drawing)) {
      this.nudge = null;
      return;
    }
    n.drag = null;
    this.placing.finish(this.project, this.contents.version);
    n.preview = this.placing.found.has(n.drawing) ? null : this.placing.tried(this.project, n.canvas, n.drawing, n.start);
  }

  /** The plane of the drawing being moved, how far away it is, and whether someone set that by hand. */
  nudged() {
    const n = this.nudge;
    const c = n && edit.findCanvas(this.project, n.canvas);
    if (!n || !c) return null;
    const place = this.places().get(n.drawing);
    const away = place ? distanceOf(c.pose, place) : n.start;
    const byHand = c.slides.some((s) => s.id === n.drawing && s.distance !== null);
    return { rail: railOf(c, n.drawing, away), distance: away, byHand };
  }

  dragNudge(from: Vec2, at: Vec2) {
    const n = this.nudge;
    const c = n && edit.findCanvas(this.project, n.canvas);
    if (!n || !c) return;
    if (!n.drag) {
      this.placing.finish(this.project, this.contents.version);
      const computed = this.placing.tried(this.project, n.canvas, n.drawing, null).get(n.drawing);
      n.drag = {
        canvas: c,
        drawing: n.drawing,
        view: this.camera,
        screen: this.window,
        from,
        distance: this.nudged()!.distance,
        computed: computed ? distanceOf(c.pose, computed) : null,
      };
    }
    this.dragTo = at;
    // Settling is quick, but once a frame is enough.
    this.dragFrame ||= requestAnimationFrame(() => {
      this.dragFrame = 0;
      this.tryDrag();
    });
  }

  private dragTo: Vec2 = [0, 0];
  private dragFrame = 0;
  private tryDrag() {
    const n = this.nudge;
    if (!n?.drag) return;
    const away = dragged(n.drag, this.dragTo);
    if (away === null) return;
    n.preview = this.placing.tried(this.project, n.canvas, n.drawing, away);
    this.changed();
  }

  /** The end of a drag, kept or not. Keeping it writes one slide, which is one undo step. */
  dropNudge(keep = true) {
    const n = this.nudge;
    if (!n?.drag) return;
    cancelAnimationFrame(this.dragFrame);
    this.dragFrame = 0;
    if (keep) this.tryDrag();
    const away = keep ? this.nudged()!.distance : n.drag.distance;
    const moved = Math.abs(away - n.drag.distance) > 1e-6;
    n.drag = null;
    if (moved) this.slide(Math.round(away * 1e4) / 1e4);
    else {
      this.freshenNudge();
      this.changed();
    }
  }

  /** Back to where Markup works the drawing out to be. */
  resetNudge() {
    this.slide(null);
  }

  private slide(away: number | null) {
    const n = this.nudge;
    if (!n) return;
    const author = this.author.name ? this.author.id : "";
    this.settle(null);
    this.store.apply((p) => edit.setSlide(p, n.canvas, { id: n.drawing, distance: away, author, time: now() }), n.canvas);
  }

  /** Lets go of the drawing, going back to the view it was drawn on if that is where you came from. */
  endNudge(back = true) {
    const n = this.nudge;
    if (!n) return;
    this.dropNudge(false);
    this.nudge = null;
    if (back && n.from === "draw" && edit.findCanvas(this.project, n.canvas)) {
      this.mode = "draw";
      this.goTo(n.canvas);
    }
    this.changed();
  }

  /** In camera mode, a tap on placed ink picks its drawing. */
  tapInk(at: Vec2): boolean {
    if (!this.hasModels || !(this.inkInModel || this.nudge)) return false;
    const id = inkAt(placedInk(this.project, this.places(), null), this.camera, this.window, at, REACH);
    for (const c of this.project.canvases) {
      const s = c.strokes.find((x) => x.id === id);
      if (!s) continue;
      if (s.drawing !== this.nudge?.drawing) {
        this.endNudge(false);
        this.startNudge(c.id, s.drawing);
      }
      return true;
    }
    return false;
  }

  private laid: { key: unknown[]; strokes: Set<string> } = { key: [], strokes: new Set() };
  /** Hands the stage the ink to show in the model. What you are drawing on shows its own. */
  layInk() {
    const except = this.mode === "draw" ? this.attached : null;
    const { canvases, layers } = this.project;
    // A drawing being moved shows whether or not the others do.
    const shown = this.inkInModel || this.nudge !== null;
    const key = [this.places(), canvases, shown, except, layers.map((l) => l.id + l.visible).join()];
    if (key.every((v, i) => v === this.laid.key[i])) return;
    const ink = shown && this.hasModels ? placedInk(this.project, this.places(), except) : [];
    this.laid = { key, strokes: new Set(ink.map((s) => s.id)) };
    this.stage.setInk(ink);
  }

  /** A canvas's ink that shows, but for what shows in the model. */
  flatInk(c: Canvas): Stroke[] {
    return stacked(this.project, c).filter((s) => !this.laid.strokes.has(s.id));
  }

  /** The camera and canvas size being drawn. On a canvas it is the canvas's own, zoomed; otherwise the window's. */
  view(): [Pose, Vec2, Zoom] {
    const c = this.canvas;
    return c ? [c.pose, c.size, this.zoom] : [this.camera, this.window, { scale: 1, x: 0, y: 0 }];
  }
  private viewKey() {
    const [pose, size] = this.view();
    return JSON.stringify([pose, size, this.contents.version]);
  }

  get sketching() {
    return this.project.display === "sketch" && this.stage.modelIds.length > 0 && !this.sheet;
  }
  /** The hand-drawn wireframe for this view, once it is ready. */
  sketchLines() {
    return this.sketching && this.lines?.key === this.viewKey() ? this.lines : null;
  }

  shot(): Shot {
    const [pose, size, zoom] = this.view();
    const k = devicePixelRatio;
    return {
      pose,
      size,
      output: [Math.max(1, Math.round(this.window[0] * k)), Math.max(1, Math.round(this.window[1] * k))],
      zoom: { scale: zoom.scale * k, x: zoom.x * k, y: zoom.y * k },
      display: this.project.display,
      models: !this.sketchLines(),
      sheets: this.stage.sheetIds.length > 0 && (this.mode === "camera" || !this.hasModels),
    };
  }

  resize(size: Vec2) {
    this.window = size;
    if (this.canvas) this.fit();
    this.camera = fitAspect({ ...this.camera }, size[0] / size[1]);
    this.moved();
  }

  /** Zoom that shows a whole canvas: edge to edge for views, with room around it for sheets. */
  private fitZoom(c: Canvas): Zoom {
    const [w, h] = this.window;
    const m = c.base ? MARGIN : { x: 0, top: 0, bottom: 0 };
    const scale = Math.max(1e-3, Math.min((w - 2 * m.x) / c.size[0], (h - m.top - m.bottom) / c.size[1]));
    return { scale, x: (w - c.size[0] * scale) / 2, y: m.top + (h - m.top - m.bottom - c.size[1] * scale) / 2 };
  }

  /** A standard view of everything: the models, or the sheets if there are none. */
  private overall(from: Pose, which: Standard): Pose {
    const { center, radius } = this.stage.sphere(!this.hasModels);
    const view = standardView(from, which, center, radius);
    const box = this.stage.bounds();
    return box ? fillWith(view, box.min, box.max) : view;
  }

  fit() {
    const c = this.canvas;
    if (c) {
      this.zoom = this.fitZoom(c);
      this.camera = throughWindow(c.pose, c.size, this.zoom, this.window);
    } else {
      this.fly(this.overall(this.camera, this.hasModels ? "corner" : "top"));
    }
    this.moved();
  }

  /** Zoom and pan the open canvas about a point in the window. */
  zoomBy(factor: number, at: Vec2, dx = 0, dy = 0) {
    const c = this.canvas;
    if (!c) return;
    const fit = this.fitZoom(c).scale;
    const scale = Math.min(fit * 60, Math.max(fit * 0.2, this.zoom.scale * factor));
    const k = scale / this.zoom.scale;
    this.zoom = { scale, x: at[0] - (at[0] - this.zoom.x) * k + dx, y: at[1] - (at[1] - this.zoom.y) * k + dy };
    this.camera = throughWindow(c.pose, c.size, this.zoom, this.window);
    this.moved();
  }

  /** Move the camera. Any move leaves the canvas you were on, so the next drawing starts a new one. */
  steer(move: (p: Pose) => Pose) {
    this.land();
    if (this.attached) {
      this.attached = null;
      this.camera = straighten(this.camera);
    }
    if (this.link) this.link.follow = false;
    if (this.camera.projection !== this.lens) {
      this.camera = this.lens === "perspective" ? asPerspective(this.camera) : asParallel(this.camera);
    }
    this.camera = move(this.camera);
    this.moved();
    this.refresh();
  }

  /** Put what is mid-picture at the center of the next turn. */
  pivot() {
    const r = ray(this.camera, [0, 0]);
    const d = this.stage.hit(r.origin, r.direction);
    if (d) this.camera = { ...this.camera, target: add(r.origin, mul(r.direction, d)) };
  }

  private land() {
    cancelAnimationFrame(this.flight);
    this.flight = 0;
  }

  fly(to: Pose, arrive: () => void = () => {}) {
    this.land();
    const from = this.camera;
    const start = performance.now();
    const quick = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const step = (t: number) => {
      const k = quick ? 1 : Math.min(1, Math.max(0, (t - start) / FLIGHT_MS));
      const eased = k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2;
      if (k < 1) {
        this.camera = between(from, to, eased);
        this.flight = requestAnimationFrame(step);
      } else {
        this.flight = 0;
        this.camera = to;
        arrive();
      }
      this.moved();
    };
    this.attached = null;
    this.flight = requestAnimationFrame(step);
  }

  standard(which: Standard) {
    if (this.link) this.link.follow = false;
    this.fly(this.overall(this.camera, which));
    this.refresh();
  }

  setLens(lens: Pose["projection"]) {
    this.lens = lens;
    this.steer((p) => p);
  }

  setDisplay(display: Display) {
    this.show((p) => ({ ...p, display }));
    this.moved();
  }

  /** Fly to a canvas and stay in the mode you were in. */
  goTo(id: string) {
    const c = edit.findCanvas(this.project, id);
    if (!c) return;
    this.endNudge(false);
    const { mode } = this;
    if (mode === "draw") this.leaveCanvas();
    if (this.link) this.link.follow = false;
    this.mode = "camera";
    this.hover = null;
    const zoom = this.fitZoom(c);
    this.fly(throughWindow(c.pose, c.size, zoom, this.window), () => {
      this.attached = id;
      this.zoom = zoom;
      this.mode = mode;
      this.syncContents();
      this.refresh();
    });
    this.refresh();
  }

  /** Next or previous canvas in the project. */
  step(by: number) {
    const list = this.project.canvases;
    if (!list.length) return;
    const at = list.findIndex((c) => c.id === this.attached);
    this.goTo(list[(at + by + list.length) % list.length].id);
  }

  /* Draw mode and camera mode */

  toggle() {
    if (this.mode === "draw") this.lookAround();
    else this.draw();
  }

  lookAround() {
    if (this.mode === "camera") return;
    this.leaveCanvas();
    this.mode = "camera";
    this.syncContents();
    // The host may have moved on while we were drawing.
    if (this.link?.follow && this.link.last && this.link.last.pose !== this.canvas?.pose) this.trackHost();
    this.moved();
    this.refresh();
  }

  draw() {
    if (this.mode === "draw") return;
    // Out of moving a drawing picked while drawing, this goes back to its view.
    if (this.nudge?.from === "draw") return this.endNudge();
    this.endNudge(false);
    this.land();
    if (!this.canvas) this.newView();
    this.mode = "draw";
    this.hover = null;
    this.syncContents();
    this.moved();
    this.refresh();
  }

  /** A new canvas at the current camera: the host's own view when following one, otherwise the window. */
  private newView() {
    const live = this.link?.follow ? this.link.last : null;
    const pose = live?.pose ?? this.camera;
    const [w, h] = this.window;
    const size: Vec2 = pose.aspect > w / h ? [w, w / pose.aspect] : [h * pose.aspect, h];
    const c = newCanvas(this.project, "View", size.map(Math.round) as Vec2, pose, { host: live?.host ?? null });
    const twin = this.project.canvases.find((x) => !x.base && isClose(x.pose, pose));
    this.fresh = c.id;
    this.attached = c.id;
    this.zoom = this.fitZoom(c);
    this.show((p) => edit.addCanvas(p, c));
    this.setOffer(twin?.id ?? null);
  }

  private setOffer(id: string | null) {
    clearTimeout(this.offerTimer);
    this.offer = id;
    if (id) this.offerTimer = window.setTimeout(() => this.setOffer(null), OFFER_MS);
    this.changed();
  }

  /** Use the nearby canvas instead of the new one. */
  takeOffer() {
    const id = this.offer;
    if (!id) return;
    this.setOffer(null);
    this.goTo(id);
  }

  /** A new canvas nobody drew or wrote on is dropped on the way out. */
  private leaveCanvas() {
    this.closeNote();
    const c = this.canvas;
    this.setOffer(null);
    this.selection = new Set();
    if (c && c.id === this.fresh && isEmpty(c)) {
      this.attached = null;
      this.show((p) => edit.removeCanvas(p, c.id));
    }
    this.fresh = null;
  }

  /** The first stroke settles where it belongs. */
  onStroke() {
    this.settle(this.activeLayer);
  }

  /** Something is about to be added, to a layer or none: show the layer, and remember who added it. */
  private settle(layer: Layer | null) {
    if (this.offer) this.setOffer(null);
    if (layer && !layer.visible) this.show((p) => edit.showLayer(p, layer.id, true));
    if (this.author.name) {
      const a = this.author;
      const known = this.project.authors.find((x) => x.id === a.id);
      if (known?.name !== a.name || known.color !== a.color) this.show((p) => edit.upsertAuthor(p, a));
    }
  }

  /* Notes */

  /** Opens a note for typing: one that is there, or a new one pinned at `at`. */
  openNote(at: Vec2, existing?: Note) {
    const c = this.canvas;
    if (!c) return;
    const round = (v: number, to: number) => Math.round(v * to) / to;
    const pin: Vec2 = [round(at[0], 100), round(at[1], 100)];
    this.selection = new Set();
    this.note = {
      canvas: c.id,
      unmade: !existing,
      note: existing
        ? { ...existing }
        : {
            id: newId("note"),
            author: this.author.name ? this.author.id : "",
            time: now(),
            text: "",
            at: pin,
            // As large on screen as any other new note, whatever the zoom.
            size: round(NOTE_SIZE / this.zoom.scale, 1000),
            ...about(this.project, c, pin, this.activeLayer.id),
          },
    };
    this.changed();
  }

  /** Closes the open note. Keeping it is one undo step; an empty one isn't kept. */
  closeNote(keep = true) {
    const open = this.note;
    if (!open) return;
    this.note = null;
    const { canvas, unmade, note } = open;
    if (keep && !unmade) this.store.apply((p) => edit.setNote(p, canvas, note.id, note.text), canvas);
    else if (keep && note.text.trim()) {
      const layer = this.project.layers.find((l) => l.id === note.layer);
      if (layer) this.settle(layer);
      this.store.apply((p) => edit.addNote(p, canvas, note), canvas);
    }
    this.changed();
  }

  removeNote() {
    const open = this.note;
    if (!open) return;
    this.note = null;
    if (!open.unmade) this.store.apply((p) => edit.removeNote(p, open.canvas, open.note.id), open.canvas);
    this.changed();
  }

  removeCurrent() {
    const c = this.canvas;
    if (!c || c.base) return;
    this.store.apply((p) => edit.removeCanvas(p, c.id), c.id);
  }

  /** Canvas frames as seen from the camera. */
  frames(): Frame[] {
    return this.project.canvases.flatMap((c) => {
      const depth = this.depthOf(c);
      const f = placeFrame(c, depth, this.camera, this.window, this.hidden.has(c.id));
      return f ? [f] : [];
    });
  }

  /** How far in front of its camera a frame hangs: part of the way to what it looks at, so it stands clear of the model. */
  private depthOf(c: Canvas): number {
    if (c.base) return distance(c.pose);
    const key = `${serialOf(c.pose)} ${this.contents.version}`;
    const known = this.depths.get(c.id);
    if (known?.key === key) return known.depth;
    const r = ray(c.pose, [0, 0]);
    const depth = (this.stage.hit(r.origin, r.direction) ?? distance(c.pose)) * STANDOFF;
    this.depths.set(c.id, { key, depth });
    return depth;
  }

  /** Canvases whose marker is behind the model. Looked up when the view is still; it is too slow to do while moving. */
  private hidden = new Set<string>();
  private findHidden() {
    const eye = this.camera.position;
    this.hidden = new Set(
      this.project.canvases
        .filter((c) => {
          const r = ray(c.pose, [0, 0]);
          const at = add(r.origin, mul(r.direction, this.depthOf(c)));
          const hit = this.stage.hit(eye, [at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]]);
          return hit !== null && hit < 0.98;
        })
        .map((c) => c.id),
    );
    this.repaint();
  }

  frameAt(x: number, y: number) {
    return frameAt(this.frames(), x, y)?.canvas.id ?? null;
  }

  /**
   * A tap in camera mode. A note goes to its view first, as it is drawn over everything else; then a
   * frame's marker does, then placed ink picks its drawing, then the rest of a frame.
   */
  tap(at: Vec2) {
    const noted = shownNoteAt(this.modelNotes(), at);
    if (noted) return this.goTo(noted.spot.canvas);
    const marked = markerAt(this.frames(), ...at)?.canvas.id;
    if (marked) return this.goTo(marked);
    if (this.tapInk(at)) return;
    const id = this.frameAt(...at);
    if (id) this.goTo(id);
    else this.endNudge(false);
  }

  /** The notes in the model as camera mode has them on screen. They show with the ink. */
  modelNotes(): ShownNote[] {
    if (this.mode !== "camera" || !this.hasModels || !(this.inkInModel || this.nudge)) return [];
    const spots = noteSpots(this.project, this.places(), this.surfaceUnder, (c) => this.depthOf(c));
    return layNotes(spots, this.camera, this.window);
  }

  /** How far along its view's axis the model is under a canvas pixel. Kept, as the view is painted while it moves. */
  private surfaceUnder = (c: Canvas, at: Vec2, note: Note): number | null => {
    const key = `${serialOf(c.pose)} ${this.contents.version} ${c.size} ${at}`;
    const known = this.surfaces.get(note.id);
    if (known?.key === key) return known.depth;
    const { origin, direction } = ray(c.pose, toNdc(c.size, ...at));
    // A parallel view also shows what is behind its eye, so its sight lines start further back.
    let back = 0;
    if (c.pose.projection === "parallel") {
      const { center, radius } = this.stage.sphere(false);
      back = Math.hypot(...center.map((v, i) => v - origin[i])) + radius;
    }
    const hit = this.stage.hit(add(origin, mul(direction, -back)), direction);
    const depth = hit === null ? null : hit - back;
    this.surfaces.set(note.id, { key, depth });
    return depth;
  };

  /* People and pens */

  setPen(change: Partial<App["pen"]>) {
    this.pen = { ...this.pen, ...change };
    this.tool = "pen";
    if (change.width) this.config.width = change.width;
    if (change.color) this.author = { ...this.author, color: change.color };
    if (this.author.id === this.config.author.id) this.config.author = this.author;
    this.keepConfig();
    this.changed();
  }

  setAuthor(a: Author) {
    this.author = a;
    this.pen = { ...this.pen, color: a.color };
    if (a.name) this.show((p) => edit.upsertAuthor(p, a));
    this.changed();
  }

  private configTimer = 0;
  keepConfig() {
    clearTimeout(this.configTimer);
    this.configTimer = window.setTimeout(() => void saveConfig(this.shell, this.config).catch(() => {}), 600);
  }

  /* Opening */

  private replace(bundle: Bundle, path: string | null) {
    this.contents.dispose();
    this.sheetView.clear();
    this.assets = bundle.assets;
    this.contents = this.newContents();
    this.placing = this.newPlacing();
    this.path = path;
    this.attached = null;
    this.fresh = null;
    this.note = null;
    this.nudge = null;
    this.lines = null;
    this.depths.clear();
    this.surfaces.clear();
    this.savedIds = path ? allIds(bundle.project) : new Set();
    this.store.reset(bundle.project);
    this.saved = this.project;
    this.layer = this.project.layers.findLast((l) => l.visible)?.id ?? this.project.layers[0].id;
    this.shell.setTitle(`${this.project.name} - Markup`);
  }

  private startBlank() {
    this.replace({ project: newProject("Untitled", this.config.palette), assets: new Map() }, null);
    this.show((p) =>
      edit.addSheets(p, [{ kind: "blank", name: "Sheet", file: null, page: null, size: BLANK, scale: 1 }], null),
    );
    this.saved = this.project;
    this.openFirst();
  }

  /** Start where there is something to see: the first canvas, or the whole model. */
  private openFirst() {
    const first = this.project.canvases[0];
    if (first) {
      this.attached = first.id;
      this.mode = first.base ? "draw" : "camera";
      this.zoom = this.fitZoom(first);
      this.camera = throughWindow(first.pose, first.size, this.zoom, this.window);
    } else {
      this.mode = "camera";
      this.camera = this.overall({ ...fallbackCamera(), aspect: this.window[0] / this.window[1] }, "corner");
    }
    this.syncContents();
    this.moved();
    this.refresh();
  }

  private async mayDiscard(): Promise<boolean> {
    this.closeNote();
    if (!this.unsaved) return true;
    const choice = await this.prompts.ask(`Save changes to ${this.project.name}?`, "Otherwise they are lost.", [
      { value: "save", label: "Save" },
      { value: "discard", label: "Don't save" },
      { value: "", label: "Cancel" },
    ]);
    if (choice === "save") return this.save();
    return choice === "discard";
  }

  watchClose() {
    this.shell.onClose(
      () => {
        this.closeNote();
        return this.unsaved;
      },
      () => this.mayDiscard(),
    );
  }

  async newFile() {
    if (await this.mayDiscard()) this.startBlank();
  }

  static readonly TYPES = ["zip", "json", "pdf", ...Object.keys(IMAGE_TYPES), ...MODEL_TYPES];

  async openDialog() {
    await this.open(await this.shell.pickFiles(App.TYPES));
  }
  async openFolderDialog() {
    const path = await this.shell.pickFolder("Open a project folder");
    if (path) await this.open([{ project: path }]);
  }

  /** Open whatever was picked, dropped, or named on the command line. */
  async open(items: Opened[]) {
    this.closeNote();
    for (const item of items) {
      await this.during(async () => {
        if ("project" in item) await this.openProject(await this.shell.readProject(item.project), item.project);
        else if (isZip(item.file.name)) await this.openProject(await readZip(await item.file.bytes()), item.file.path);
        else await this.addBase(item.file);
      });
    }
  }

  /** One of the projects that come with the app. It has no path, so saving asks where to. */
  async openExample(name: string) {
    this.closeNote();
    await this.during(async () => {
      const found = await fetch(`examples/${name}.markup.zip`);
      if (!found.ok) throw new Error("This example is missing. Reinstalling Markup brings it back.");
      await this.openProject(await readZip(new Uint8Array(await found.arrayBuffer())), null);
    });
  }

  private async openProject(bundle: Bundle, path: string | null) {
    if (bundle.project.id === this.project.id && (!path || path !== this.path)) {
      const choice = await this.prompts.ask(
        `Merge this copy of ${this.project.name}?`,
        "It is the same project. Merging adds its new markups to the one you have open.",
        [
          { value: "merge", label: "Merge" },
          { value: "open", label: "Open it instead" },
          { value: "", label: "Cancel" },
        ],
      );
      if (choice === "merge") {
        const m = merge({ project: this.project, assets: this.assets }, bundle);
        for (const [k, v] of m.bundle.assets) this.assets.set(k, v);
        this.store.apply(() => m.bundle.project, this.attached);
        this.prompts.say(mergeNews(m));
        return;
      }
      if (choice !== "open") return;
    }
    if (!(await this.mayDiscard())) return;
    this.replace(bundle, path);
    await this.contents.sync(this.project, true);
    this.openFirst();
  }

  /** Bring an image, PDF or model into the project. */
  async addBase(file: Picked): Promise<void> {
    const ext = extension(file.name);
    const stem = file.name.replace(/\.[^.]+$/, "");
    const stored = `bases/${slug(stem)}-${newId("f").slice(2)}.${ext}`;
    const bytes = await file.bytes();
    let added: string | null = null;
    if (MODEL_TYPES.includes(ext)) {
      await this.addModel(stem, stored, bytes);
      return;
    }
    const sheet = { name: stem, file: stored, page: null as number | null };
    if (IMAGE_TYPES[ext]) {
      const picture = await readImage(bytes);
      const size: Vec2 = [picture.width, picture.height];
      picture.close();
      this.assets.set(stored, bytes);
      this.store.apply((p) => {
        const next = edit.addSheets(p, [{ ...sheet, kind: "image", size, scale: paperScale("image") }], this.stage.bounds());
        added = next.canvases[next.canvases.length - 1].id;
        return next;
      });
    } else if (ext === "pdf") {
      const sizes = await pdfPages(bytes);
      this.assets.set(stored, bytes);
      const pages = sizes.map((size, i) => ({
        ...sheet,
        kind: "pdf" as const,
        name: sizes.length > 1 ? `${stem} p${i + 1}` : stem,
        page: i + 1,
        size,
        scale: paperScale("pdf"),
      }));
      this.store.apply((p) => {
        const next = edit.addSheets(p, pages, this.stage.bounds());
        added = next.canvases[next.canvases.length - pages.length].id;
        return next;
      });
    } else {
      throw new Error(`Markup can't open ${file.name}. It reads projects, PDFs, images and models (${MODEL_TYPES.join(", ")}).`);
    }
    this.nameAfter(stem);
    this.mode = "draw";
    this.attached = added;
    if (this.canvas) this.fit();
    this.refresh();
  }

  /** `replaces`: an earlier version of the same model, from the same host. */
  private async addModel(name: string, stored: string, bytes: Uint8Array, replaces?: Model) {
    const model: Model = { id: newId("model"), kind: "model", name, file: stored, up_axis: usualUp(stored) };
    await this.contents.load(model, bytes);
    this.closeNote();
    this.assets.set(stored, bytes);
    this.store.apply((p) => {
      const rest = replaces ? { ...p, bases: p.bases.filter((b) => b.id !== replaces.id) } : p;
      return edit.addModel(rest, model, this.stage.bounds());
    });
    this.nameAfter(name);
    if (this.link?.follow && this.link.last) {
      if (this.mode === "camera") this.trackHost();
      return;
    }
    if (replaces) return;
    this.mode = "camera";
    this.attached = null;
    this.camera = this.overall({ ...fallbackCamera(), aspect: this.window[0] / this.window[1] }, "corner");
    this.syncContents();
    this.moved();
    this.refresh();
  }

  /** An unnamed project takes the name of the first thing opened in it. */
  private nameAfter(name: string) {
    if (!this.path && this.project.name === "Untitled") this.rename(name);
  }

  rename(name: string) {
    if (!name.trim() || name === this.project.name) return;
    this.show((p) => ({ ...p, name: name.trim() }));
    this.shell.setTitle(`${name.trim()} - Markup`);
  }

  /* Saving and exporting */

  save = async (): Promise<boolean> => {
    if (this.path) return this.saveTo(this.path);
    const path = await this.shell.pickSave(this.project.name, false);
    if (!path) return false;
    if (this.shell.files) this.rename(path.split(/[/\\]/).at(-1)!.replace(/(\.markup)?(\.zip)?$/i, ""));
    return this.saveTo(path);
  };

  /** One zip to pass to someone else. The open project stays where it is. */
  async sendCopy() {
    const path = await this.shell.pickSave(this.project.name, true);
    if (!path) return;
    await this.during(async () => {
      await this.shell.saveProject(path, await this.filesOf(this.stamped()));
      this.prompts.say("Saved a copy to send. Open the reply here to merge it.");
    });
  }

  private stamped = () => ({ ...withRemovals(this.project, this.savedIds), modified: now() });

  private async saveTo(path: string): Promise<boolean> {
    const done = await this.during(async () => {
      const before = this.project;
      const project = this.stamped();
      await this.shell.saveProject(path, await this.filesOf(project));
      this.savedIds = allIds(project);
      const untouched = this.project === before;
      this.show((p) => ({ ...p, removed: project.removed, modified: project.modified }));
      if (untouched) this.saved = this.project;
      if (this.shell.files) this.path = path;
      this.prompts.say(this.unsaved ? "Saved. There are newer changes." : "Saved.");
      return true;
    });
    return done ?? false;
  }

  /** Everything in a project folder, with a picture of each canvas. Pictures are kept until the canvas changes. */
  private async filesOf(p: Project): Promise<Files> {
    await this.contents.sync(p, !this.hasModels);
    const raster = makeRaster(p, this.stage, this.contents.painter, PREVIEW);
    const shown = [p.display, this.contents.version, ...p.layers.map((l) => l.id + l.visible)].join(" ");
    return folderFiles({ project: p, assets: this.assets }, async (c) => {
      let kept = this.previews.get(c);
      if (kept?.key !== shown) {
        kept = { key: shown, bytes: await raster.composite(c, stacked(p, c), shownNotes(p, c)) };
        this.previews.set(c, kept);
      }
      return kept.bytes;
    });
  }

  /** From the export dialog. Returns where the files went, or null. */
  async export(request: ExportRequest, folder: string | null): Promise<string[] | null> {
    const paths = await this.during(async () => {
      const bundle = this.current();
      const { files, warnings } = await exportProject(bundle, request, await this.rasterFor(bundle));
      const written = await this.shell.writeFiles(folder, slug(this.project.name), files);
      this.prompts.say([`Exported ${count(written.length, "file")}.`, ...warnings].join(" "));
      return written;
    });
    return paths ?? null;
  }

  private current = (): Bundle => ({ project: this.project, assets: this.assets });

  private async rasterFor(b: Bundle) {
    if (b.project === this.project) {
      await this.contents.sync(b.project, !this.hasModels);
      return makeRaster(b.project, this.stage, this.contents.painter);
    }
    return rasterOf(b, (problem) => this.prompts.say(problem));
  }

  /** What commands from connectors run against. */
  host(version: string): Host {
    const own = commandHost(this.shell, version, (problem) => this.prompts.say(problem));
    return { ...own, current: this.current, raster: (b) => this.rasterFor(b) };
  }

  /* Hosts */

  async connect(version: string) {
    if (!this.shell.bridge) return;
    await startLink(this.shell.bridge, {
      source: (name) => {
        this.link = name ? { source: name, last: null, follow: true } : null;
        if (name) this.show((p) => (p.source ? p : { ...p, source: name }));
        this.refresh();
      },
      camera: (c) => {
        if (!this.link) return;
        this.link.last = c;
        if (this.link.follow && this.mode === "camera") this.trackHost();
      },
      model: async (path, name) => {
        const item = await this.shell.openPath(path);
        if (!("file" in item)) throw new Error(`${path} is a folder.`);
        const bytes = await item.file.bytes();
        const stored = `bases/${slug(name)}-${newId("f").slice(2)}.${extension(path)}`;
        const old = this.project.bases.find((b): b is Model => b.kind === "model" && b.name === name);
        if (this.mode === "draw" && !this.hasModels) this.lookAround();
        await this.addModel(name, stored, bytes, old);
      },
      command: (c: Command): Promise<Result> => run(c, this.host(version)),
    });
  }

  private trackHost() {
    const last = this.link?.last;
    if (!last) return;
    this.land();
    this.attached = null;
    this.camera = fitAspect(last.pose, this.window[0] / this.window[1]);
    this.moved();
    this.refresh();
  }

  setFollow(on: boolean) {
    if (!this.link) return;
    this.link.follow = on;
    if (on) {
      this.lookAround();
      this.trackHost();
    }
    this.refresh();
  }
}

function fallbackCamera(): Pose {
  return { projection: "perspective", position: [8, -10, 6], target: [0, 0, 0], up: [0, 0, 1], fov_deg: 32, aspect: 1.6, shift: [0, 0] };
}

/** Pictures of a project that isn't on screen, drawn on a stage of its own. */
async function rasterOf(b: Bundle, report: (problem: string) => void, sharpness?: number) {
  const stage = new Stage(document.createElement("canvas"));
  const contents = new Contents(stage, b.assets, report);
  await contents.sync(b.project, !b.project.bases.some((x) => x.kind === "model"));
  return makeRaster(b.project, stage, contents.painter, sharpness);
}

/** Commands on projects named by path, with nothing on screen. */
export function commandHost(shell: Shell, version: string, report: (problem: string) => void): Host {
  return {
    version,
    open: (path) => shell.readProject(path),
    current: () => null,
    async save(path, b) {
      const raster = await rasterOf(b, report, PREVIEW);
      await shell.saveProject(path, await folderFiles(b, (c) => raster.composite(c, stacked(b.project, c), shownNotes(b.project, c))));
    },
    write: (folder, files) => shell.writeFiles(folder, "", files),
    raster: (b) => rasterOf(b, report),
  };
}
