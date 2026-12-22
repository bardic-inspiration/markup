import { outlines, pathData } from "../../ink/outline.ts";
import type { Canvas, Project } from "../model.ts";
import { inkOf, type Variant } from "./select.ts";

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

function base64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** The canvas over its base, with one named group per layer. */
export function toSvg(p: Project, c: Canvas, v: Variant, basePng: Uint8Array): string {
  const [w, h] = c.size;
  const ink = inkOf(p, c, v);
  const groups = v.layers.map((l) => {
    const paths = ink
      .filter((s) => s.layer === l.id)
      .map((s) => `    <path fill="${s.color}" d="${pathData(outlines(s))}"/>`);
    const name = escape(l.name);
    return `  <g id="${l.id}" inkscape:groupmode="layer" inkscape:label="${name}">\n    <title>${name}</title>\n${paths.join("\n")}\n  </g>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <title>${escape(c.caption ? `${c.name}: ${c.caption}` : c.name)}</title>
  <image width="${w}" height="${h}" href="data:image/png;base64,${base64(basePng)}"/>
${groups.join("\n")}
</svg>
`;
}
