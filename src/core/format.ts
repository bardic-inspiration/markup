/** Projects to and from files. The folder and the zip hold the same files. */

import Ajv, { type ErrorObject } from "ajv";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import FORMAT from "../../schema/FORMAT.md?raw";
import schema from "../../schema/markup-0.2.schema.json";
import { assignDrawings } from "./drawings.ts";
import { type Canvas, type Note, type Project, SCHEMA, STRIDE, type Stroke } from "./model.ts";

export { FORMAT, schema };
export type Files = Map<string, Uint8Array>;

/** A project with the files its bases need. */
export interface Bundle {
  project: Project;
  /** Path inside the project to bytes. */
  assets: Files;
}

export const text = strToU8;

const ajv = new Ajv({ allErrors: false, allowUnionTypes: true });
ajv.addSchema(schema, "markup");
const check = (kind: "project" | "canvas" | "export") => ajv.compile({ $ref: `markup#/$defs/${kind}` });
const checks = { project: check("project"), canvas: check("canvas"), export: check("export") };

function explain(where: string, e: ErrorObject | undefined): Error {
  return new Error(`${where} is not valid: ${e?.instancePath || "the file"} ${e?.message ?? ""}`);
}

export function validate(kind: keyof typeof checks, data: unknown, where: string): void {
  if (!checks[kind](data)) throw explain(where, checks[kind].errors?.[0]);
}

/** JSON with sorted keys, and number lists on one line, so a stroke is one line of a diff. */
export function stringify(value: unknown, indent = ""): string {
  if (Array.isArray(value)) {
    if (value.every((v) => typeof v === "number")) return `[${value.join(",")}]`;
    const inner = `${indent}  `;
    return `[\n${value.map((v) => inner + stringify(v, inner)).join(",\n")}\n${indent}]`;
  }
  if (value && typeof value === "object") {
    const inner = `${indent}  `;
    const rows = Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, v]) => `${inner}${JSON.stringify(k)}: ${stringify(v, inner)}`);
    return rows.length ? `{\n${rows.join(",\n")}\n${indent}}` : "{}";
  }
  return JSON.stringify(value);
}

/** A canvas as stored: strokes and notes grouped by layer, bottom to top. */
export function canvasFile(c: Canvas, layers: string[]): object {
  const { strokes, notes, ...rest } = c;
  return {
    schema: SCHEMA,
    ...rest,
    layers: layers
      .map((layer) => ({
        layer,
        strokes: strokes.filter((s) => s.layer === layer).map(({ layer: _, ...s }) => s),
        notes: notes.filter((n) => n.layer === layer).map(({ layer: _, ...n }) => n),
      }))
      .filter((g) => g.strokes.length || g.notes.length),
  };
}

type StoredCanvas = Omit<Canvas, "strokes" | "notes"> & {
  schema: string;
  layers: { layer: string; strokes: Omit<Stroke, "layer">[]; notes: Omit<Note, "layer">[] }[];
};

/** Everything except base files and rendered images. */
export function projectFiles(p: Project): Files {
  const files: Files = new Map();
  const { canvases, ...rest } = p;
  files.set("project.json", text(`${stringify({ ...rest, canvases: canvases.map((c) => c.id) })}\n`));
  for (const c of canvases) {
    files.set(`canvases/${c.id}.json`, text(`${stringify(canvasFile(c, p.layers.map((l) => l.id)))}\n`));
  }
  files.set("FORMAT.md", text(FORMAT));
  return files;
}

/** Everything a project folder or zip holds. `preview` draws a canvas over its base, as PNG. */
export async function folderFiles({ project, assets }: Bundle, preview: (c: Canvas) => Promise<Uint8Array>): Promise<Files> {
  const files = projectFiles(project);
  for (const c of project.canvases) files.set(`canvases/${c.id}.png`, await preview(c));
  for (const b of project.bases) {
    const bytes = b.file && assets.get(b.file);
    if (bytes) files.set(b.file!, bytes);
  }
  return files;
}

/** Ids are used as file names, so they can't be allowed to wander. */
const SAFE_ID = /^[a-z0-9][a-z0-9-]*$/i;
const SAFE_BASE = /^bases\/[^/\\]+$/;

function parse(bytes: Uint8Array, where: string): Record<string, unknown> {
  try {
    return JSON.parse(strFromU8(bytes));
  } catch {
    throw new Error(`${where} is not readable JSON.`);
  }
}

const OLD = "markup/0.1";

/**
 * Gives a 0.1 canvas file the fields it lacks, so that it can be validated like any other. Each stroke
 * is a drawing of its own until `assignDrawings` has valid strokes to look at.
 */
function upgradeCanvas(data: Record<string, unknown>): Record<string, unknown> {
  const each = (list: unknown, change: (t: Record<string, unknown>) => object) =>
    Array.isArray(list) ? list.map((t) => (t && typeof t === "object" ? change(t) : t)) : list;
  const layers = each(data.layers, (g) => ({ ...g, notes: [], strokes: each(g.strokes, (s) => ({ ...s, drawing: s.id })) }));
  return { ...data, schema: SCHEMA, slides: [], layers };
}

/** Reads a project through `read`, which resolves paths inside the folder or zip. */
export async function readProject(read: (path: string) => Promise<Uint8Array>): Promise<Bundle> {
  const raw = parse(await read("project.json"), "project.json");
  if (raw.schema === OLD) raw.schema = SCHEMA;
  if (typeof raw.schema === "string" && raw.schema.startsWith("markup/") && raw.schema !== SCHEMA) {
    throw new Error(`This project uses format ${raw.schema}, and this version of Markup reads ${SCHEMA}.`);
  }
  validate("project", raw, "project.json");
  const { canvases: ids, ...rest } = raw as unknown as Omit<Project, "canvases"> & { canvases: string[] };

  const known = new Set(rest.layers.map((l) => l.id));
  const bases = new Set(rest.bases.map((b) => b.id));
  const canvases = await Promise.all(
    ids.map(async (id) => {
      const where = `canvases/${id}.json`;
      if (!SAFE_ID.test(id)) throw new Error(`project.json lists a canvas with an unusable id: ${id}`);
      const stored = parse(await read(where), where);
      const old = stored.schema === OLD;
      const data = old ? upgradeCanvas(stored) : stored;
      validate("canvas", data, where);
      const { schema: _, layers, ...canvas } = data as unknown as StoredCanvas;
      if (canvas.id !== id) throw new Error(`${where} has a different id inside: ${canvas.id}`);
      if (canvas.base && !bases.has(canvas.base)) throw new Error(`${where} sits on a sheet that isn't in project.json.`);
      const strokes = layers.flatMap((g) => {
        if (!known.has(g.layer)) throw new Error(`${where} uses a layer that isn't in project.json: ${g.layer}`);
        return g.strokes.map((s) => {
          if (s.points.length % STRIDE) throw new Error(`${where}: stroke ${s.id} has a broken point list.`);
          return { ...s, layer: g.layer };
        });
      });
      const notes = layers.flatMap((g) => g.notes.map((n) => ({ ...n, layer: g.layer })));
      const c: Canvas = { ...canvas, strokes, notes };
      return old ? assignDrawings(c) : c;
    }),
  );

  const assets: Files = new Map();
  for (const b of rest.bases) {
    if (!b.file || assets.has(b.file)) continue;
    if (!SAFE_BASE.test(b.file)) throw new Error(`project.json points outside the project: ${b.file}`);
    assets.set(b.file, await read(b.file));
  }
  return { project: { ...rest, canvases } as Project, assets };
}

export const zip = (files: Files): Uint8Array => zipSync(Object.fromEntries(files), { level: 6 });

/** Files in a zip. If everything sits in one folder, as when a folder was zipped by hand, that folder is stripped. */
export function unzip(bytes: Uint8Array): Files {
  let found: Record<string, Uint8Array>;
  try {
    found = unzipSync(bytes);
  } catch {
    throw new Error("This zip can't be read. It may be damaged or incomplete.");
  }
  const all = Object.entries(found).filter(([k]) => !k.endsWith("/") && !k.startsWith("__MACOSX/"));
  const root = all.map(([k]) => k).find((k) => k === "project.json" || k.endsWith("/project.json"));
  if (!root) throw new Error("This zip doesn't contain a Markup project.");
  const prefix = root.slice(0, -"project.json".length);
  return new Map(all.filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k.slice(prefix.length), v]));
}

export const readZip = (bytes: Uint8Array): Promise<Bundle> => {
  const files = unzip(bytes);
  return readProject(async (path) => {
    const f = files.get(path);
    if (!f) throw new Error(`The zip is missing ${path}.`);
    return f;
  });
};

/** Every id that a later merge has to know was deleted. */
export function allIds(p: Project): Set<string> {
  return new Set([
    ...p.layers.map((l) => l.id),
    ...p.bases.map((b) => b.id),
    ...p.canvases.flatMap((c) => [c.id, ...c.strokes.map((s) => s.id), ...c.notes.map((n) => n.id)]),
  ]);
}

/** Note what was in the last saved version and is gone now. */
export function withRemovals(p: Project, saved: Set<string>): Project {
  const present = allIds(p);
  const removed = new Set(p.removed.filter((id) => !present.has(id)));
  for (const id of saved) if (!present.has(id)) removed.add(id);
  return { ...p, removed: [...removed].sort() };
}
