/**
 * Ink as standard PDF annotations: Ink for pen strokes, Line for straightedge work.
 * The PDF and FDF writers both take their annotations from here.
 */

import { bounds, simplify } from "../../ink/geometry.ts";
import { DASH, outlines, segments } from "../../ink/outline.ts";
import type { Canvas, Layer, Project, Stroke } from "../model.ts";
import { inkOf, type Variant } from "./select.ts";

/** Canvas pixels to PDF page space: `[a b c d e f]`, as in a PDF `cm`. */
export type Matrix = [number, number, number, number, number, number];

/** Strokes that make one markup, so a handwritten word is one row in a markups list, not twelve. */
export interface Markup {
  layer: Layer;
  author: string;
  strokes: Stroke[];
}

/** Longest pause inside one markup. */
const PAUSE_MS = 4000;

export function markups(p: Project, c: Canvas, v: Variant): Markup[] {
  const authors = new Map(p.authors.map((a) => [a.id, a.name]));
  const layers = new Map(v.layers.map((l) => [l.id, l]));
  const out: Markup[] = [];
  let ended = 0;
  for (const s of inkOf(p, c, v)) {
    const m = out.at(-1);
    const first = m?.strokes[0];
    const began = Date.parse(s.time);
    const joins =
      first &&
      !s.straight &&
      !first.straight &&
      first.layer === s.layer &&
      first.author === s.author &&
      first.color === s.color &&
      first.width === s.width &&
      first.line === s.line &&
      began - ended < PAUSE_MS &&
      began >= ended;
    ended = began + s.points[s.points.length - 1];
    if (joins) m!.strokes.push(s);
    else out.push({ layer: layers.get(s.layer)!, author: authors.get(s.author) ?? "", strokes: [s] });
  }
  return out;
}

const n = (v: number) => String(Number(v.toFixed(3)));

export const apply = (m: Matrix, x: number, y: number): [number, number] => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
];

export const matrixScale = (m: Matrix) => Math.hypot(m[0], m[1]);

export const rgb = (hex: string): number[] =>
  [1, 3, 5].map((i) => Number((Number.parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(4)));

/** PDF operators that fill strokes with their true, pressure-shaped outlines. */
export function inkOperators(strokes: Stroke[], m: Matrix): string {
  let ops = `q ${m.map(n).join(" ")} cm\n`;
  let color = "";
  for (const s of strokes) {
    if (s.color !== color) {
      color = s.color;
      ops += `${rgb(color).join(" ")} rg\n`;
    }
    for (const o of outlines(s)) {
      if (o.length < 3) continue;
      const { start, curves } = segments(o);
      let [px, py] = start;
      ops += `${n(px)} ${n(py)} m\n`;
      for (const c of curves) {
        if (c.length === 2) ops += `${n(c[0])} ${n(c[1])} l\n`;
        else {
          // PDF has cubic curves only.
          const [cx, cy, x, y] = c;
          const k = 2 / 3;
          ops += `${n(px + k * (cx - px))} ${n(py + k * (cy - py))} ${n(x + k * (cx - x))} ${n(y + k * (cy - y))} ${n(x)} ${n(y)} c\n`;
          [px, py] = [x, y];
        }
      }
      ops += "h f\n";
    }
  }
  return `${ops}Q\n`;
}

const pdfDate = (iso: string) => `D:${iso.replace(/\D/g, "").slice(0, 14)}Z`;

/** A PDF dictionary as plain values. Strings starting with "/" are names; `Text` marks literal strings. */
export class Text {
  readonly value: string;
  constructor(value: string) {
    this.value = value;
  }
}
export type Dict = { [key: string]: DictValue };
export type DictValue = number | string | Text | Dict | DictValue[];

export function annotation(mk: Markup, c: Canvas, m: Matrix): Dict {
  const first = mk.strokes[0];
  const width = first.width * matrixScale(m);
  const boxes = mk.strokes.map((s) => bounds(s.points));
  const pad = first.width * 1.3;
  const corners = [
    apply(m, Math.min(...boxes.map((b) => b[0])) - pad, Math.min(...boxes.map((b) => b[1])) - pad),
    apply(m, Math.max(...boxes.map((b) => b[2])) + pad, Math.max(...boxes.map((b) => b[3])) + pad),
  ];
  const [xs, ys] = [corners.map((q) => q[0]), corners.map((q) => q[1])];
  const round = (v: number) => Number(v.toFixed(3));
  const dash = first.line === "solid" ? null : DASH[first.line].map((k) => round(Math.max(k, 0.01) * width));
  const last = mk.strokes[mk.strokes.length - 1];

  const common: Dict = {
    Type: "/Annot",
    Rect: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(round),
    NM: new Text(first.id),
    T: new Text(mk.author),
    Subj: new Text(mk.layer.name),
    Contents: new Text(c.caption ?? ""),
    CreationDate: new Text(pdfDate(first.time)),
    M: new Text(pdfDate(last.time)),
    F: 4,
    C: rgb(first.color),
    BS: { Type: "/Border", W: round(width), S: dash ? "/D" : "/S", ...(dash ? { D: dash } : {}) },
  };
  if (first.straight) {
    const p = first.points;
    const ends = [...apply(m, p[0], p[1]), ...apply(m, p[p.length - 4], p[p.length - 3])];
    return { ...common, Subtype: "/Line", L: ends.map(round) };
  }
  const paths = mk.strokes.map((s) => {
    const line = simplify(s.points, 0.2);
    if (line.length === 1) line.push([line[0][0] + 0.01, line[0][1]]);
    return line.flatMap(([x, y]) => apply(m, x, y).map(round));
  });
  return { ...common, Subtype: "/Ink", InkList: paths };
}

/** PDF review state for a canvas's status, or null while it is open. */
export function reviewState(c: Canvas): string | null {
  return { open: null, accepted: "Accepted", rejected: "Rejected", done: "Completed" }[c.review.status];
}
