/**
 * DXF R12, the version everything reads: polylines on layers named like ours.
 *
 * Parallel views are written at true size and position in project units, so a plan markup
 * lands on the plan. Perspective views have no scale, so they are written in canvas pixels.
 */

import { DASH } from "../../ink/outline.ts";
import { simplify } from "../../ink/geometry.ts";
import { axes, dot, ray, toNdc } from "../camera.ts";
import type { Canvas, Project, Vec2 } from "../model.ts";
import { inkOf, type Variant } from "./select.ts";

/** AutoCAD's 255 colours: nine fixed, 24 hues in ten shades, six greys. */
const ACI: [number, number, number, number][] = (() => {
  const fixed = [0xff0000, 0xffff00, 0x00ff00, 0x00ffff, 0x0000ff, 0xff00ff];
  const list = fixed.map((v, i) => [i + 1, v >> 16, (v >> 8) & 255, v & 255] as [number, number, number, number]);
  const tones = [255, 189, 129, 104, 79];
  for (let i = 10; i < 250; i++) {
    const hue = (Math.floor(i / 10) - 1) / 4;
    const top = tones[Math.floor((i % 10) / 2)];
    const low = i % 2 ? (top * 2) / 3 : 0;
    const x = 1 - Math.abs((hue % 2) - 1);
    const [r, g, b] = [[1, x, 0], [x, 1, 0], [0, 1, x], [0, x, 1], [x, 0, 1], [1, 0, x]][Math.floor(hue)];
    list.push([i, low + (top - low) * r, low + (top - low) * g, low + (top - low) * b]);
  }
  [51, 80, 105, 130, 190].forEach((v, i) => list.push([250 + i, v, v, v]));
  return list;
})();

export function nearestAci(hex: string): number {
  const v = Number.parseInt(hex.slice(1), 16);
  const [r, g, b] = [v >> 16, (v >> 8) & 255, v & 255];
  // 7 is drawn black on white and white on black, which is what black and white ink should do.
  if (Math.max(r, g, b) < 26 || Math.min(r, g, b) > 240) return 7;
  let best = [7, Infinity];
  for (const [i, x, y, z] of ACI) {
    const d = 2 * (r - x) ** 2 + 4 * (g - y) ** 2 + 3 * (b - z) ** 2;
    if (d < best[1]) best = [i, d];
  }
  return best[0];
}

/** Layer names in R12: 31 characters, no spaces or punctuation beyond $ - _. */
function layerNames(v: Variant): Map<string, string> {
  const used = new Set<string>();
  return new Map(
    v.layers.map((l) => {
      const base =
        l.name
          .normalize("NFKD")
          .replace(/[^A-Za-z0-9$_-]+/g, "_")
          .replace(/^_|_$/g, "")
          .toUpperCase()
          .slice(0, 28) || "LAYER";
      let name = base;
      for (let i = 2; used.has(name); i++) name = `${base}_${i}`;
      used.add(name);
      return [l.id, name];
    }),
  );
}

export function toDxf(p: Project, c: Canvas, v: Variant): string {
  const { right, up } = axes(c.pose);
  const flat = c.pose.projection === "parallel";
  const scale = flat && c.pose.projection === "parallel" ? c.pose.height / c.size[1] : 1;
  const place = ([x, y]: Vec2): Vec2 => {
    if (!flat) return [x, c.size[1] - y];
    const { origin } = ray(c.pose, toNdc(c.size, x, y));
    return [dot(origin, right), dot(origin, up)];
  };

  const ink = inkOf(p, c, v);
  const names = layerNames(v);
  const out: (string | number)[] = [];
  const put = (...pairs: (string | number)[]) => out.push(...pairs);
  const real = (n: number) => String(Number(n.toFixed(6)));

  put(999, `Markup: ${c.name.replace(/[^\x20-\x7e]/g, "?")}. Units: ${flat ? p.units : "canvas pixels"}.`);
  put(0, "SECTION", 2, "HEADER", 9, "$ACADVER", 1, "AC1009", 0, "ENDSEC");

  const typical = ink.length ? (ink.reduce((s, x) => s + x.width, 0) / ink.length) * scale : scale;
  put(0, "SECTION", 2, "TABLES", 0, "TABLE", 2, "LTYPE", 70, 3);
  put(0, "LTYPE", 2, "CONTINUOUS", 70, 0, 3, "Solid line", 72, 65, 73, 0, 40, 0);
  const [on, off] = [DASH.dashed[0] * typical, DASH.dashed[1] * typical];
  put(0, "LTYPE", 2, "DASHED", 70, 0, 3, "__ __ __", 72, 65, 73, 2, 40, real(on + off), 49, real(on), 49, real(-off));
  const gap = DASH.dotted[1] * typical;
  put(0, "LTYPE", 2, "DOTTED", 70, 0, 3, ". . . .", 72, 65, 73, 2, 40, real(gap), 49, 0, 49, real(-gap));
  put(0, "ENDTAB", 0, "TABLE", 2, "LAYER", 70, v.layers.length + 1);
  for (const name of ["0", ...names.values()]) put(0, "LAYER", 2, name, 70, 0, 62, 7, 6, "CONTINUOUS");
  put(0, "ENDTAB", 0, "ENDSEC", 0, "SECTION", 2, "ENTITIES");

  const linetype = { solid: "CONTINUOUS", dashed: "DASHED", dotted: "DOTTED" };
  for (const s of ink) {
    const layer = names.get(s.layer)!;
    const w = real(s.width * scale);
    const line = simplify(s.points, 0.3).map(place);
    if (line.length === 1) line.push(line[0]);
    put(0, "POLYLINE", 8, layer, 6, linetype[s.line], 62, nearestAci(s.color), 66, 1, 10, 0, 20, 0, 30, 0, 70, 0, 40, w, 41, w);
    for (const [x, y] of line) put(0, "VERTEX", 8, layer, 10, real(x), 20, real(y), 30, 0);
    put(0, "SEQEND", 8, layer);
  }
  put(0, "ENDSEC", 0, "EOF");

  let text = "";
  for (let i = 0; i < out.length; i += 2) text += `${String(out[i]).padStart(3)}\r\n${out[i + 1]}\r\n`;
  return text;
}
