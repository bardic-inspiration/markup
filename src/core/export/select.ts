/** What goes into an export: which canvases, and which combination of layers per picture. */

import { type Canvas, type Layer, type Project, stacked, type Stroke, visibleLayers } from "../model.ts";

export interface Variant {
  /** Names of the options shown, joined; empty when there are none to tell apart. */
  suffix: string;
  layers: Layer[];
}

export interface Selection {
  canvases: Canvas[];
  layers: Layer[];
  /** One per combination of options. Alternatives never share a picture. */
  variants: Variant[];
}

function match<T extends { id: string; name: string }>(list: T[], wanted: string[] | null | undefined, what: string): T[] {
  if (!wanted) return list;
  const found = wanted.map((w) => {
    const hit = list.find((t) => t.id === w) ?? list.find((t) => t.name.toLowerCase() === w.toLowerCase());
    if (!hit) throw new Error(`There is no ${what} called “${w}”. There is: ${list.map((t) => t.name).join(", ")}.`);
    return hit;
  });
  return list.filter((t) => found.includes(t));
}

export function variantsOf(layers: Layer[]): Variant[] {
  const groups = new Map<string, Layer[]>();
  for (const l of layers) if (l.kind === "option") groups.set(l.group ?? "", [...(groups.get(l.group ?? "") ?? []), l]);
  let picks: Layer[][] = [[]];
  for (const options of groups.values()) picks = picks.flatMap((p) => options.map((o) => [...p, o]));
  const several = picks.length > 1;
  return picks.map((chosen) => ({
    suffix: several ? chosen.map((l) => l.name).join(" ") : "",
    layers: layers.filter((l) => l.kind !== "option" || chosen.includes(l)),
  }));
}

export function select(p: Project, canvases?: string[] | null, layers?: string[] | null): Selection {
  const chosen = layers ? match(p.layers, layers, "layer") : visibleLayers(p);
  return { canvases: match(p.canvases, canvases, "view"), layers: chosen, variants: variantsOf(chosen) };
}

export const inkOf = (p: Project, c: Canvas, v: Variant): Stroke[] => stacked(p, c, v.layers);

export function slug(s: string): string {
  return (
    s
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-|-$/g, "") || "untitled"
  );
}

/** Readable file names, one per canvas, with a number added where names repeat. */
export function fileNames(canvases: Canvas[]): Map<string, string> {
  const used = new Set<string>();
  return new Map(
    canvases.map((c) => {
      const base = slug(c.name);
      let name = base;
      for (let i = 2; used.has(name); i++) name = `${base}-${i}`;
      used.add(name);
      return [c.id, name];
    }),
  );
}

export const withSuffix = (name: string, v: Variant) => (v.suffix ? `${name}.${slug(v.suffix)}` : name);
