/**
 * From raw input to stored points. Smoothing, pressure and thinning-out happen here, once,
 * so the stored points are the drawn line and nothing downstream reinterprets them.
 */

import { STRIDE } from "../core/model.ts";

export interface PenOptions {
  /** Canvas pixels per screen pixel: distances below are what the hand feels. */
  unit: number;
  /** 0 ignores pressure, 1 uses it fully. */
  sensitivity: number;
}

/** How much of the way each sample moves toward the input. */
const FOLLOW = 0.62;
/** Screen pixels between stored points. */
const SPACING = 1.6;
/** Screen pixels over which a line without real pressure lifts off. */
const LIFT = 26;

const r2 = (n: number) => Math.round(n * 100) / 100;

export class PenPath {
  readonly points: number[] = [];
  private x = 0;
  private y = 0;
  private p = 0;
  private t = 0;
  private last: [number, number, number] | null = null;
  private real = false;
  private options: PenOptions;

  constructor(options: PenOptions) {
    this.options = options;
  }

  /** `pressure` is null when the device has none; the line then gets its weight from speed. */
  add(x: number, y: number, pressure: number | null, ms: number): void {
    const { unit, sensitivity } = this.options;
    const target = pressure === null ? this.fromSpeed(x, y, ms) : pressure;
    const p = 0.5 + (target - 0.5) * sensitivity;
    if (pressure !== null) this.real = true;
    if (!this.last) {
      [this.x, this.y, this.p, this.t] = [x, y, pressure === null ? p * 0.5 : p, ms];
      this.push();
    } else {
      this.x += (x - this.x) * FOLLOW;
      this.y += (y - this.y) * FOLLOW;
      this.p += (p - this.p) * 0.35;
      this.t = ms;
      const n = this.points.length;
      if (Math.hypot(this.x - this.points[n - STRIDE], this.y - this.points[n - STRIDE + 1]) >= SPACING * unit) {
        this.push();
      }
    }
    this.last = [x, y, ms];
  }

  /** Catch up with the pen, and taper the end if the device didn't report its own lift. */
  finish(): number[] {
    if (!this.last) return this.points;
    [this.x, this.y] = this.last;
    const n = this.points.length;
    if (Math.hypot(this.x - this.points[n - STRIDE], this.y - this.points[n - STRIDE + 1]) > 0.3 * this.options.unit) {
      this.push();
    }
    if (!this.real) this.taper();
    return this.points;
  }

  private push() {
    this.points.push(r2(this.x), r2(this.y), r2(this.p), Math.round(this.t));
  }

  private fromSpeed(x: number, y: number, ms: number): number {
    if (!this.last) return 0.5;
    const moved = Math.hypot(x - this.last[0], y - this.last[1]) / this.options.unit;
    const speed = moved / Math.max(1, ms - this.last[2]);
    return 0.62 - 0.32 * Math.min(1, speed / 2.5);
  }

  private taper() {
    const pts = this.points;
    let left = 0;
    for (let i = pts.length - STRIDE; i >= 0; i -= STRIDE) {
      if (i < pts.length - STRIDE) left += Math.hypot(pts[i] - pts[i + STRIDE], pts[i + 1] - pts[i + STRIDE + 1]);
      const k = left / (LIFT * this.options.unit);
      if (k >= 1) break;
      pts[i + 2] = r2(pts[i + 2] * (0.35 + 0.65 * k));
    }
  }
}
