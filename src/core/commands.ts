/**
 * Commands a machine can give: from the command line, or over the connector bridge.
 * Both arrive as the same object and run through the same function.
 */

import { exportProject, type ExportRequest, FORMATS, type Format, type Raster } from "./export/index.ts";
import type { Bundle, Files } from "./format.ts";
import { merge, type Merged } from "./merge.ts";

export type Command =
  | ({ name: "export"; project?: string; out: string } & ExportRequest)
  | { name: "merge"; project: string; copies: string[] }
  | { name: "help" }
  | { name: "version" };

/** What a command needs from its surroundings. */
export interface Host {
  version: string;
  open(path: string): Promise<Bundle>;
  /** The project on screen, if there is one. */
  current(): Bundle | null;
  save(path: string, bundle: Bundle): Promise<void>;
  /** Writes files under a folder and returns their full paths. */
  write(folder: string, files: Files): Promise<string[]>;
  raster(bundle: Bundle): Raster | Promise<Raster>;
}

export interface Result {
  /** Lines for a person or a script to read. */
  lines: string[];
  warnings: string[];
}

export const HELP = `Markup

  markup [file]                     Open a project, image, PDF or model.
  markup export <project> --format pdf,png,json --out <folder>
                                    Export without opening a window.
  markup merge <project> <copy>...  Bring reviewers' copies into a project.
  markup version

Export options
  --format   ${Object.keys(FORMATS).join(", ")}
  --out      Folder to write to. Created if needed.
  --view     Only this view, by name or id. Repeat for more.
  --layer    Only this layer, by name or id. Repeat for more.
             Without it, the layers that are visible in the project.

A project is a .markup folder or a .markup.zip file.`;

function formats(list: string): Format[] {
  return list.split(",").map((raw) => {
    const f = raw.trim().toLowerCase();
    if (!Object.hasOwn(FORMATS, f)) throw new Error(`Unknown format “${raw}”. Use ${Object.keys(FORMATS).join(", ")}.`);
    return f as Format;
  });
}

export function parseArgs(args: string[]): Command {
  const [name, ...rest] = args;
  if (name === "version" || name === "--version") return { name: "version" };
  if (name === "help" || name === "--help" || name === "-h" || rest.includes("--help")) return { name: "help" };

  const files: string[] = [];
  const options = new Map<string, string[]>();
  const known = name === "export" ? ["format", "out", "view", "layer"] : [];
  for (let i = 0; i < rest.length; i++) {
    const m = rest[i].match(/^--([a-z]+)(?:=(.*))?$/s);
    if (!m) {
      files.push(rest[i]);
      continue;
    }
    if (!known.includes(m[1])) throw new Error(`Unknown option --${m[1]}. Run “markup help”.`);
    const value = m[2] ?? rest[++i];
    if (value === undefined) throw new Error(`--${m[1]} needs a value.`);
    options.set(m[1], [...(options.get(m[1]) ?? []), value]);
  }

  if (name === "export") {
    if (files.length !== 1) throw new Error("Say which project to export: markup export <project> --format pdf --out <folder>");
    const [format, out] = [options.get("format"), options.get("out")];
    if (!format) throw new Error("Say which formats to export, for example --format pdf,png");
    if (!out) throw new Error("Say where to export to, for example --out exports");
    return {
      name,
      project: files[0],
      formats: formats(format.join(",")),
      out: out.at(-1)!,
      views: options.get("view") ?? null,
      layers: options.get("layer") ?? null,
    };
  }
  if (name === "merge") {
    if (files.length < 2) throw new Error("Say what to merge: markup merge <project> <copy>...");
    return { name, project: files[0], copies: files.slice(1) };
  }
  throw new Error(`Unknown command “${name}”. Run “markup help”.`);
}

export async function run(command: Command, host: Host): Promise<Result> {
  switch (command.name) {
    case "version":
      return { lines: [`markup ${host.version}`], warnings: [] };
    case "help":
      return { lines: [HELP], warnings: [] };
    case "export": {
      const bundle = command.project ? await host.open(command.project) : host.current();
      if (!bundle) throw new Error("No project is open.");
      if (!command.formats?.length) throw new Error("Say which formats to export.");
      if (!command.out) throw new Error("Say where to export to.");
      const request = { ...command, formats: formats(command.formats.join(",")) };
      const { files, warnings } = await exportProject(bundle, request, await host.raster(bundle));
      return { lines: await host.write(command.out, files), warnings };
    }
    case "merge": {
      let bundle = await host.open(command.project);
      const lines: string[] = [];
      for (const copy of command.copies) {
        const m = merge(bundle, await host.open(copy));
        bundle = m.bundle;
        lines.push(`${copy}: ${count(m.strokes, "stroke")}, ${count(m.notes, "note")}, ${count(m.canvases, "view")} added, ${m.changed} changed`);
      }
      await host.save(command.project, bundle);
      return { lines, warnings: [] };
    }
    default:
      throw new Error(`Unknown command “${(command as { name: string }).name}”.`);
  }
}

export const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** What a merge brought in, for the person who opened the copy. */
export function mergeNews(m: Merged): string {
  const news = [
    m.strokes && count(m.strokes, "stroke"),
    m.notes && count(m.notes, "note"),
    m.canvases && count(m.canvases, "new view"),
    m.changed && count(m.changed, "change"),
  ].filter((t) => t !== 0);
  if (!news.length) return "Merged. This copy had no new or changed ink or notes.";
  return `Merged ${[news.slice(0, -1).join(", "), news.at(-1)].filter(Boolean).join(" and ")}.`;
}

export const isZip = (path: string) => /\.zip$/i.test(path);

