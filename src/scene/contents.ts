/** Keeps a stage holding what a project says it should: models, and sheets with their ink on them. */

import { drawStrokes } from "../canvas/ink.ts";
import type { Files } from "../core/format.ts";
import { isSheet, type Model, type Project, type Sheet, stacked } from "../core/model.ts";
import { flatten, missingMeshes, readModel } from "./models.ts";
import { SheetPainter } from "./sheets.ts";
import type { Stage } from "./stage.ts";

/** Numbers objects, so "has this changed?" is a comparison of short strings. */
const serials = new WeakMap<object, number>();
let serial = 0;
export function serialOf(o: object): number {
  let n = serials.get(o);
  if (n === undefined) serials.set(o, (n = ++serial));
  return n;
}

export class Contents {
  painter: SheetPainter;
  /** Goes up when a model comes, goes or turns. */
  version = 0;
  private loaded = new Map<string, Model["up_axis"]>();
  private failed = new Set<string>();
  private queue: Promise<void> = Promise.resolve();
  readonly stage: Stage;
  private assets: Files;
  private report: (problem: string) => void;

  constructor(stage: Stage, assets: Files, report: (problem: string) => void) {
    this.stage = stage;
    this.assets = assets;
    this.report = report;
    this.painter = new SheetPainter(assets);
  }

  /** Loads one model now. Throws if it can't be read. */
  async load(m: Model, bytes: Uint8Array): Promise<void> {
    const root = await readModel(m.name + m.file.slice(m.file.lastIndexOf(".")), bytes);
    const mesh = flatten(root, m.up_axis);
    const missing = missingMeshes(root);
    if (!mesh.index.length && !mesh.lines.length) {
      throw new Error(
        m.file.endsWith(".3dm")
          ? `${m.name} has no meshes saved in it. In Rhino, shade the viewport, then save again.`
          : `${m.name} has no geometry to show.`,
      );
    }
    if (missing) {
      this.report(`${missing} of the objects in ${m.name} have no saved mesh, so they don't show. In Rhino, shade the viewport, then save again.`);
    }
    this.stage.setModel(m.id, mesh);
    this.loaded.set(m.id, m.up_axis);
    this.version++;
  }

  /** Brings the stage in line with a project. Calls run one after another. */
  sync(p: Project, sheets: boolean): Promise<void> {
    this.queue = this.queue.then(() => this.update(p, sheets));
    return this.queue;
  }

  private async update(p: Project, sheets: boolean) {
    const models = p.bases.filter((b): b is Model => b.kind === "model");
    for (const id of this.stage.modelIds) {
      if (models.some((m) => m.id === id)) continue;
      this.stage.dropModel(id);
      this.loaded.delete(id);
      this.version++;
    }
    for (const m of models) {
      const key = `${m.id} ${m.up_axis}`;
      if (this.loaded.get(m.id) === m.up_axis || this.failed.has(key)) continue;
      try {
        await this.load(m, this.assets.get(m.file)!);
      } catch (e) {
        this.failed.add(key);
        this.report(e instanceof Error ? e.message : String(e));
      }
    }
    if (sheets) await this.updateSheets(p);
  }

  private async updateSheets(p: Project) {
    const all = p.bases.filter(isSheet);
    for (const id of this.stage.sheetIds) if (!all.some((s) => s.id === id)) this.stage.dropSheet(id);
    // A long drawing set gets smaller pictures each, to stay within memory.
    const longest = Math.max(512, Math.min(2048, 2048 / Math.sqrt(all.length / 6)));
    for (const s of all) {
      const c = p.canvases.find((x) => x.base === s.id);
      const key = [serialOf(s), c ? serialOf(c.strokes) : 0, p.layers.map((l) => l.id + l.visible).join()].join(" ");
      if (this.stage.hasSheet(s.id, key)) continue;
      const k = longest / Math.max(...s.size);
      try {
        const picture = await this.painter.paint(s, [0, 0, ...s.size], k);
        const ctx = picture.getContext("2d")!;
        ctx.setTransform(k, 0, 0, k, 0, 0);
        if (c) drawStrokes(ctx, stacked(p, c));
        this.stage.setSheet(s, key, picture);
      } catch (e) {
        if (!this.failed.has(s.id)) this.report(e instanceof Error ? e.message : String(e));
        this.failed.add(s.id);
      }
    }
  }

  dispose() {
    this.painter.dispose();
    for (const id of this.stage.modelIds) this.stage.dropModel(id);
    for (const id of this.stage.sheetIds) this.stage.dropSheet(id);
  }
}

/** The sheet a canvas in draw mode sits on, sharp at any zoom. */
export class SheetView {
  private whole: { id: string; scale: number; picture: HTMLCanvasElement } | null = null;
  private detail: { region: [number, number, number, number]; scale: number; picture: HTMLCanvasElement } | null = null;
  private turn = 0;

  /** Draws what there is, in canvas coordinates. */
  draw(ctx: CanvasRenderingContext2D, s: Sheet) {
    const [w, h] = s.size;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
    if (this.whole?.id !== s.id) return;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(this.whole.picture, 0, 0, w, h);
    if (this.detail) ctx.drawImage(this.detail.picture, ...this.detail.region);
  }

  /** Get sharper pictures for the visible part, then call `ready`. `scale` is output pixels per sheet pixel. */
  async sharpen(painter: SheetPainter, s: Sheet, visible: [number, number, number, number], scale: number, ready: () => void) {
    if (s.kind === "blank") return;
    const turn = ++this.turn;
    // An image has no more to show than its own pixels.
    const top = s.kind === "image" ? 1 : 16;
    scale = Math.min(scale, top);
    if (this.whole?.id !== s.id) {
      const k = Math.min(top, 4, 2400 / Math.max(...s.size), Math.max(scale, 1));
      const picture = await painter.paint(s, [0, 0, ...s.size], k);
      if (turn !== this.turn && this.whole?.id === s.id) return;
      this.whole = { id: s.id, scale: k, picture };
      this.detail = null;
      ready();
      if (turn !== this.turn) return;
    }
    if (scale <= this.whole.scale * 1.05) {
      if (this.detail) {
        this.detail = null;
        ready();
      }
      return;
    }
    const x = Math.max(0, visible[0]);
    const y = Math.max(0, visible[1]);
    const region: [number, number, number, number] = [
      x,
      y,
      Math.min(s.size[0], visible[0] + visible[2]) - x,
      Math.min(s.size[1], visible[1] + visible[3]) - y,
    ];
    if (region[2] <= 0 || region[3] <= 0) return;
    const picture = await painter.paint(s, region, scale);
    if (turn !== this.turn) return;
    this.detail = { region, scale, picture };
    ready();
  }

  clear() {
    this.turn++;
    this.whole = this.detail = null;
  }
}
