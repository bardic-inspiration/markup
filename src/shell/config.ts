/** Preferences, in a plain JSON file people can edit: `~/.markup/config.json`. */

import { type Author, newId, PALETTE } from "../core/model.ts";
import type { Shell } from "./shell.ts";

export interface Config {
  /** Ink colours for new projects. */
  palette: string[];
  /** A shared palette: a JSON list of colours, or a file with a `palette` list. Wins over `palette`. */
  palette_file: string | null;
  /** Lineweight in screen pixels. */
  width: number;
  /** 0 ignores pen pressure, 1 uses it fully. */
  pressure: number;
  /** Who is drawing unless someone else is picked. */
  author: Author;
}

const isColour = (c: unknown): c is string => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c);
const colours = (v: unknown): string[] | null => {
  const list = Array.isArray(v) ? v : (v as { palette?: unknown } | null)?.palette;
  if (!Array.isArray(list)) return null;
  const good = list.filter(isColour);
  return good.length ? good : null;
};
const between = (v: unknown, lo: number, hi: number, otherwise: number) =>
  typeof v === "number" && v >= lo && v <= hi ? v : otherwise;

const parse = (text: string | null): unknown => {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
};

export async function loadConfig(shell: Shell): Promise<Config> {
  const raw = (parse(await shell.readConfig()) ?? {}) as Partial<Config>;
  const palette_file = typeof raw.palette_file === "string" ? raw.palette_file : null;
  const shared = palette_file ? colours(parse(await shell.readText(palette_file))) : null;
  const palette = shared ?? colours(raw.palette) ?? PALETTE;
  const a = raw.author;
  return {
    palette,
    palette_file,
    width: between(raw.width, 0.5, 40, 3),
    pressure: between(raw.pressure, 0, 1, 1),
    author:
      a && /^[\w-]+$/.test(a.id ?? "") && typeof a.name === "string"
        ? { id: a.id, name: a.name, color: isColour(a.color) ? a.color : palette[0] }
        : { id: newId("author"), name: "", color: palette[0] },
  };
}

export const saveConfig = (shell: Shell, c: Config) => shell.writeConfig(`${JSON.stringify(c, null, 2)}\n`);
