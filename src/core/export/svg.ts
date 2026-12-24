import { outlines, pathData } from "../../ink/outline.ts";
import type { Canvas, Note, Project, Vec2 } from "../model.ts";
import { noteLayout, notesOn } from "../notes.ts";
import { inkOf, type Variant } from "./select.ts";

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

function base64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** A pin and its words as text, with the white halo they have on screen. */
function noteSvg(n: Note, size: Vec2): string {
  const { lines, x, y, step, anchor } = noteLayout(n, size);
  const halo = (width: number) => `fill="#000" stroke="#fff" stroke-width="${width}" paint-order="stroke"`;
  const [px, py] = n.at;
  const spans = lines.map((l, i) => `<tspan x="${x}" y="${y + i * step}">${escape(l)}</tspan>`).join("");
  return `    <circle cx="${px}" cy="${py}" r="${n.size * 0.2}" ${halo(n.size * 0.24)}/>
    <text font-family="'Host Grotesk', sans-serif" font-size="${n.size}" text-anchor="${anchor}" stroke-linejoin="round" ${halo(n.size * 0.28)}>${spans}</text>`;
}

/** The canvas over its base, with one named group per layer. */
export function toSvg(p: Project, c: Canvas, v: Variant, basePng: Uint8Array): string {
  const [w, h] = c.size;
  const ink = inkOf(p, c, v);
  const notes = notesOn(c, v.layers);
  const groups = v.layers.map((l) => {
    const paths = ink
      .filter((s) => s.layer === l.id)
      .map((s) => `    <path fill="${s.color}" d="${pathData(outlines(s))}"/>`);
    const words = notes.filter((n) => n.layer === l.id).map((n) => noteSvg(n, c.size));
    const name = escape(l.name);
    return `  <g id="${l.id}" inkscape:groupmode="layer" inkscape:label="${name}">\n    <title>${name}</title>\n${[...paths, ...words].join("\n")}\n  </g>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <title>${escape(c.caption ? `${c.name}: ${c.caption}` : c.name)}</title>
  <image width="${w}" height="${h}" href="data:image/png;base64,${base64(basePng)}"/>
${groups.join("\n")}
</svg>
`;
}
