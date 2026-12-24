/** A practiced hand: strokes for the example projects, drawn on views by way of the model. */

import { fromNdc, project } from "../../src/core/camera.ts";
import { type Canvas, type Stroke, STRIDE, type Vec2, type Vec3 } from "../../src/core/model.ts";
import { handDrawn, seeded } from "../../src/ink/hand.ts";

export interface Style {
  layer: string;
  author: string;
  color: string;
  width: number;
  line?: Stroke["line"];
}

/** Capitals as an architect letters them: single strokes on a grid 4 wide and 6 high. */
const LETTERS: Record<string, string> = {
  A: "0 6 2 0 4 6|.7 4 3.4 3.8", B: "0 0 0 6|0 0 2.6 .2 3 1.500 2.400 2.800 0 3|2.400 2.900 3.500 4.300 2.800 5.800 0 6", C: "3.700 .8 2.200 0 .6 1.200 .1 3.300 1 5.500 2.600 6 3.900 5",
  D: "0 0 0 6|0 0 2.500 .5 3.700 2.700 2.800 5.300 0 6", E: "3.400 0 0 0 0 6 3.500 6|0 3 2.700 2.900", F: "3.400 0 0 0 0 6|0 3 2.600 2.900", G: "3.700 .9 2.200 0 .5 1.300 .2 3.600 1.300 5.800 3.700 5.400 3.700 3.400 2.200 3.400",
  H: "0 0 0 6|3.600 0 3.600 6|0 3.100 3.600 2.900", I: "0 0 0 6", J: "2.800 0 2.800 4.800 1.600 6 .1 5", K: "0 0 0 6|3.400 0 0 3.500|1.100 2.600 3.600 6", L: "0 0 0 6 3.200 6", M: "0 6 .4 0 2.300 4.200 4.200 0 4.600 6",
  N: "0 6 0 0 3.500 6 3.500 0", O: "2 0 .4 1.200 .2 3.900 1.700 6 3.600 4.900 3.900 2.200 2.700 .2 1.700 0", P: "0 6 0 0 2.700 .2 3.300 1.700 2.500 3.200 0 3.400", Q: "2 0 .4 1.200 .2 3.900 1.700 6 3.600 4.900 3.900 2.200 2.700 .2 1.700 0|2.500 4.400 4.200 6.500",
  R: "0 6 0 0 2.700 .2 3.200 1.600 2.400 3 0 3.200|1.700 3.200 3.600 6", S: "3.300 .7 1.800 0 .4 1 .8 2.500 2.900 3.500 3.200 5.100 1.700 6 .1 5.200", T: "0 0 4 0|2 0 2 6", U: "0 0 .1 4.600 1.700 6 3.400 4.700 3.600 0", V: "0 0 1.900 6 3.900 0",
  W: "0 0 1.100 6 2.600 1.600 4.100 6 5.300 0", X: "0 0 3.600 6|3.500 0 0 6", Y: "0 0 1.900 3 3.800 0|1.900 3 1.800 6", Z: "0 0 3.500 0 0 6 3.700 6",
  0: "2 0 .4 1.200 .2 3.900 1.700 6 3.600 4.900 3.900 2.200 2.700 .2 1.700 0", 1: "0 1.200 1.200 0 1.200 6", 2: "0 1.200 1.500 0 3.200 1.200 2.600 3 0 6 3.600 6", 3: "0 .4 2.200 0 3.200 1.400 1.400 2.800 3.400 4.200 2.200 6 0 5.500", 4: "2.600 6 2.600 0 0 4.100 3.800 4.100",
  5: "3.200 0 .4 0 .2 2.700 2.300 2.400 3.400 4 2.200 6 0 5.400", 6: "2.800 0 .7 2.400 .3 4.700 1.700 6 3.300 4.600 2.200 3 .5 3.800", 7: "0 0 3.600 0 1.200 6", 8: "1.900 2.900 .5 1.500 1.900 0 3.200 1.400 .3 4.400 1.800 6 3.500 4.600 1.900 2.900", 9: "3.200 2 1.700 3.200 .4 1.700 1.700 0 3.200 1.300 2.500 6",
  ".": "0 5.700 .2 6", ",": "0 5.600 -.3 6.900", "-": "0 3.200 2 3.100", "+": "0 3.200 3 3.100|1.500 1.700 1.500 4.700", "?": "0 1 1.500 0 3 1.300 1.500 3 1.400 4.200|1.300 5.700 1.500 6", "/": "0 6.500 2.600 -.5", "°": ".8 0 0 .8 .8 1.600 1.600 .8 .8 0", "'": ".3 0 0 1.200",
};

export class Pen {
  readonly strokes: Stroke[] = [];
  private canvas: Pick<Canvas, "pose" | "size">;
  private random: () => number;
  private clock: number;
  private seed: number;
  style: Style;

  constructor(canvas: Pick<Canvas, "pose" | "size">, seed: number, began: string, style: Style) {
    this.canvas = canvas;
    this.random = seeded(seed);
    this.seed = seed;
    this.clock = Date.parse(began);
    this.style = style;
  }

  /** Where a point of the model shows on the canvas. */
  at = (p: Vec3): Vec2 => {
    const n = project(this.canvas.pose, p);
    if (!n) throw new Error(`${p} is behind the camera.`);
    return fromNdc(this.canvas.size, n);
  };

  private put(points: number[], more: Partial<Style>, straight = false) {
    const { layer, author, color, width, line = "solid" } = { ...this.style, ...more };
    let ms = 0;
    const timed = points.map((v, i) => {
      const k = i % STRIDE;
      if (k === 3) return Math.round((ms += i > STRIDE ? Math.hypot(points[i - 3] - points[i - 7], points[i - 2] - points[i - 6]) * 1.4 : 0));
      return Math.round(v * 100) / 100;
    });
    const id = `s-${this.seed.toString(36)}${this.strokes.length.toString(36).padStart(4, "0")}`;
    this.strokes.push({ id, layer, drawing: id, author, time: new Date(this.clock).toISOString(), color, width, line, straight, points: timed });
    this.clock += ms + 420;
  }

  /** A quick line through points on the canvas. */
  line(points: Vec2[], more: Partial<Style> = {}) {
    this.put(handDrawn(points, 1, this.random).points, more);
  }
  /** The same through points of the model. */
  trace(points: Vec3[], more: Partial<Style> = {}) {
    this.line(points.map(this.at), more);
  }
  ruled(a: Vec2, b: Vec2, more: Partial<Style> = {}) {
    this.put([...a, 0.5, 0, ...b, 0.5, 0], more, true);
  }

  /** One flowing stroke near all the points. */
  curve(points: Vec2[], more: Partial<Style> = {}, closed = false) {
    const p = closed ? [...points, points[0], points[1]] : points;
    const get = (i: number) => p[Math.min(p.length - 1, Math.max(0, i))];
    const out: number[] = [];
    const n = p.length - 1;
    for (let i = 0; i < n; i++) {
      const [a, b, c, d] = [get(i - 1), get(i), get(i + 1), get(i + 2)];
      const steps = Math.max(2, Math.round(Math.hypot(c[0] - b[0], c[1] - b[1]) / 7));
      for (let k = i ? 1 : 0; k <= steps; k++) {
        const t = k / steps;
        const f = (m: 0 | 1) => 0.5 * (2 * b[m] + (c[m] - a[m]) * t + (2 * a[m] - 5 * b[m] + 4 * c[m] - d[m]) * t * t + (3 * b[m] - a[m] - 3 * c[m] + d[m]) * t ** 3);
        const u = (i + t) / n;
        const press = 0.3 + 0.32 * Math.sin(Math.PI * Math.min(1, u * 1.15)) + 0.09 * Math.sin(u * 17 + this.seed);
        out.push(f(0), f(1), Math.max(0.12, press), 0);
      }
    }
    this.put(out, more);
  }
  flow(points: Vec3[], more: Partial<Style> = {}) {
    this.curve(points.map(this.at), more);
  }

  /** Parallel strokes across a quad: top left, top right, bottom right, bottom left. */
  hatch([a, b, c, d]: Vec2[], gap: number, more: Partial<Style> = {}) {
    const mix = (p: Vec2, q: Vec2, t: number): Vec2 => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    const n = Math.max(2, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / gap));
    for (let i = 0; i <= n; i++) {
      const t = Math.min(1, Math.max(0, (i + (this.random() - 0.5) * 0.4) / n));
      const s = Math.min(1, t + 0.1 + this.random() * 0.03);
      this.line([mix(d, c, t), mix(a, b, s)], more);
    }
  }

  /** The loops of a crown of leaves. */
  crown([x, y]: Vec2, r: number, more: Partial<Style> = {}, lobes = 11) {
    const loop = (k: number, turn: number, wobble: number, from = 0, to = 1) =>
      Array.from({ length: Math.round(lobes * 4 * (to - from)) + 1 }, (_, i): Vec2 => {
        const u = from + (i / (lobes * 4 * (to - from))) * (to - from);
        const a = u * Math.PI * 2 + turn;
        const bump = r * k * (1 + wobble * Math.sin(u * lobes * Math.PI * 2) + (this.random() - 0.5) * 0.07);
        return [x + Math.cos(a) * bump * 1.06, y + Math.sin(a) * bump * 0.9];
      });
    this.curve(loop(1, this.random() * 6, 0.075, 0, 1.06), more);
    this.curve(loop(0.66, 0.4 + this.random(), 0.1, 0, 0.36), more);
    this.curve(loop(0.4, 3.4 + this.random(), 0.12, 0, 0.42), more);
  }

  /** A curved arrow. */
  arrow(points: Vec2[], more: Partial<Style> = {}) {
    this.curve(points, more);
    const [a, b] = points.slice(-2);
    const way = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const l = 15;
    const barb = (s: number): Vec2 => [b[0] - Math.cos(way + s) * l, b[1] - Math.sin(way + s) * l];
    this.line([barb(0.46), b, barb(-0.5)], more);
  }

  /** A standing figure: a head, and one line for the coat. `feet` on the canvas, `h` in pixels. */
  person([x, y]: Vec2, h: number, more: Partial<Style> = {}, lean = 0) {
    const p = (u: number, v: number): Vec2 => [x + (u + lean * v) * h, y - v * h];
    this.curve([p(0.02, 1), p(-0.062, 0.95), p(-0.03, 0.865), p(0.05, 0.88), p(0.062, 0.96), p(0, 1.005)], more);
    this.curve([p(-0.02, 0.85), p(-0.135, 0.76), p(-0.15, 0.5), p(-0.1, 0.4), p(-0.08, 0.2), p(-0.05, 0)], more);
    this.curve([p(0.02, 0.85), p(0.14, 0.75), p(0.145, 0.48), p(0.1, 0.38), p(0.09, 0.18), p(0.1, 0.01)], more);
    this.curve([p(0.02, 0.42), p(0.02, 0.2), p(0, 0.02)], more);
  }

  /** Lettering, from the top left. Returns the width. */
  letter(text: string, [x, y]: Vec2, size: number, more: Partial<Style> = {}): number {
    const k = size / 6;
    let at = x;
    for (const c of text.toUpperCase()) {
      const glyph = LETTERS[c];
      if (!glyph) {
        at += 2.9 * k;
        continue;
      }
      let wide = 0;
      const [up, lift] = [1 + (this.random() - 0.5) * 0.09, (this.random() - 0.5) * 0.3];
      for (const run of glyph.split("|")) {
        const n = run.split(" ").map(Number);
        const line: Vec2[] = [];
        for (let i = 0; i < n.length; i += 2) {
          wide = Math.max(wide, n[i]);
          // A slight lean, and no two letters quite alike.
          line.push([at + (n[i] + (6 - n[i + 1]) * 0.09 + (this.random() - 0.5) * 0.13) * k, y + (n[i + 1] * up + lift + (this.random() - 0.5) * 0.13) * k]);
        }
        const round = /[BCDGJOPQRSU0235689?°]/.test(c) && line.length > 3;
        if (round) this.curve(line, more);
        else this.line(line, more);
      }
      at += (wide + 1.75) * k;
    }
    return at - x;
  }
  note(lines: string[], at: Vec2, size = 17, more: Partial<Style> = {}) {
    lines.forEach((l, i) => this.letter(l, [at[0], at[1] + i * size * 1.75], size, { width: size * 0.115, ...more }));
  }
}
