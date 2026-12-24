/**
 * The data model. Everything the app knows about a project is in these types, and
 * everything else (canvas, scene, exporters) is a view of them.
 *
 * World space is right-handed, Z up. Canvas space is pixels, origin top left, Y down.
 */

export const SCHEMA = "markup/0.2";

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];

interface PoseBase {
  position: Vec3;
  /** A point on the view axis. Its distance is what orbiting turns around. */
  target: Vec3;
  up: Vec3;
  /** Width over height. */
  aspect: number;
  /** Lens shift: offset of the picture's center from the view axis, in half-widths and half-heights. */
  shift: Vec2;
}

export type Pose = PoseBase &
  (
    | { projection: "perspective"; /** Vertical field of view. */ fov_deg: number }
    | { projection: "parallel"; /** Visible height in project units. */ height: number }
  );

/** The camera exactly as the host application reported it, kept beside the normalized pose. */
export interface HostView {
  source: string;
  scene: string | null;
  tag: string | null;
  raw: unknown;
}

export const LINETYPES = ["solid", "dashed", "dotted"] as const;
export type Linetype = (typeof LINETYPES)[number];

/** Numbers stored per point: x, y, pressure (0 to 1), milliseconds since the stroke began. */
export const STRIDE = 4;

/** When each part of a stroke or note was last changed after it was saved or sent, ISO 8601. */
export interface Changed {
  /** Where it is: a stroke's `points`, a note's `at`. */
  place?: string;
  /** What it is part of: its `layer` and `drawing`. */
  group?: string;
  /** What a note says: its `text`. */
  words?: string;
}

export interface Stroke {
  id: string;
  layer: string;
  /** The drawing it belongs to: strokes made as one thing. */
  drawing: string;
  author: string;
  /** When the stroke began, ISO 8601. */
  time: string;
  /** Absent while it is as first drawn. */
  changed?: Changed;
  /** `#rrggbb` */
  color: string;
  /** Lineweight in canvas pixels at pressure 0.5. */
  width: number;
  line: Linetype;
  /** Drawn with the straightedge: two points, constant weight. */
  straight: boolean;
  /** Flat `[x, y, pressure, ms, ...]`. */
  points: number[];
}

/** A few typed words pinned to a canvas. */
export interface Note {
  id: string;
  layer: string;
  author: string;
  /** When it was written, ISO 8601. */
  time: string;
  /** Absent while it is as first written. */
  changed?: Changed;
  text: string;
  /** Pin, in canvas pixels. */
  at: Vec2;
  /** Text height in canvas pixels. */
  size: number;
  /** The drawing it is about, or null for a note on the view. */
  drawing: string | null;
}

/** How far away someone put a drawing. */
export interface Slide {
  /** The drawing. */
  id: string;
  /** Along the view axis to the middle of the drawing's box, in project units. Null once it is reset. */
  distance: number | null;
  author: string;
  time: string;
}

export const LAYER_KINDS = ["topic", "option", "round"] as const;
export type LayerKind = (typeof LAYER_KINDS)[number];

export interface Layer {
  id: string;
  name: string;
  kind: LayerKind;
  /** Options sharing a group are alternatives: one shows at a time. */
  group: string | null;
  visible: boolean;
  created: string;
}

export const STATUSES = ["open", "accepted", "rejected", "done"] as const;
export type Status = (typeof STATUSES)[number];

export interface Canvas {
  id: string;
  name: string;
  caption: string | null;
  /** The sheet this lies on, or null for a view into the scene. */
  base: string | null;
  size: Vec2;
  pose: Pose;
  host: HostView | null;
  /** Vanishing points placed by hand, in canvas pixels. */
  guides: Vec2[];
  /** Review state, for passing a project back and forth. */
  review: { status: Status; by: string | null; at: string | null };
  created: string;
  strokes: Stroke[];
  notes: Note[];
  slides: Slide[];
}

export interface Sheet {
  id: string;
  kind: "blank" | "image" | "pdf";
  name: string;
  /** Path inside the project, null for a blank sheet. */
  file: string | null;
  /** Page of a PDF, from 1. */
  page: number | null;
  /** Pixels for images, points for PDF pages. */
  size: Vec2;
  /** World position of the sheet's lower left corner. Sheets lie flat, facing up. */
  position: Vec3;
  /** Project units per pixel or point. */
  scale: number;
}

export interface Model {
  id: string;
  kind: "model";
  name: string;
  file: string;
  /** Which way is up in the source file. */
  up_axis: "Y" | "Z";
}

export type Base = Sheet | Model;

export interface Author {
  id: string;
  name: string;
  color: string;
}

export type Display = "arctic" | "sketch";

export interface Project {
  schema: typeof SCHEMA;
  id: string;
  name: string;
  units: string;
  up_axis: "Z";
  /** Application the model comes from, if a connector said so. */
  source: string | null;
  created: string;
  modified: string;
  display: Display;
  palette: string[];
  authors: Author[];
  layers: Layer[];
  bases: Base[];
  canvases: Canvas[];
  /** Ids of saved strokes, notes, canvases, layers and bases that were deleted later, so merging copies doesn't revive them. */
  removed: string[];
}

export const isSheet = (b: Base): b is Sheet => b.kind !== "model";

export function newId(prefix: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return prefix + "-" + Array.from(bytes, (b) => (b % 36).toString(36)).join("");
}

export const now = () => new Date().toISOString();

/** Meters per PDF point, and per image pixel at the CSS 96 to the inch. */
export const paperScale = (kind: Sheet["kind"]) => 0.0254 / (kind === "pdf" ? 72 : 96);

/** Ink colors, named after the pigments. */
export const PALETTE = ["#000000", "#c8102e", "#0a3a82", "#0b6b4f", "#b8661b", "#6b7078"];

export function newLayer(name: string, kind: LayerKind = "topic", group: string | null = null): Layer {
  return {
    id: newId("layer"),
    name,
    kind,
    group: kind === "option" ? (group ?? "options") : null,
    visible: true,
    created: now(),
  };
}

export function newProject(name = "Untitled", palette = PALETTE): Project {
  const t = now();
  return {
    schema: SCHEMA,
    id: newId("project"),
    name,
    units: "m",
    up_axis: "Z",
    source: null,
    created: t,
    modified: t,
    display: "arctic",
    palette: [...palette],
    authors: [],
    layers: [newLayer("Markup")],
    bases: [],
    canvases: [],
    removed: [],
  };
}

/** `View 03`, one past the highest number in use. */
export function nextName(p: Project, word: string): string {
  let top = 0;
  for (const c of p.canvases) {
    const m = c.name.match(/^(\p{L}+) (\d+)$/u);
    if (m && m[1] === word) top = Math.max(top, Number(m[2]));
  }
  return `${word} ${String(top + 1).padStart(2, "0")}`;
}

/** Id that reads like its name and stays unique when copies of a project are merged. */
export function canvasId(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return newId(slug || "view");
}

/** The top view that a sheet's canvas uses: a parallel camera straight above it. */
export function sheetPose(s: Sheet): Pose {
  const [w, h] = [s.size[0] * s.scale, s.size[1] * s.scale];
  const target: Vec3 = [s.position[0] + w / 2, s.position[1] + h / 2, s.position[2]];
  return {
    projection: "parallel",
    position: [target[0], target[1], target[2] + Math.max(w, h)],
    target,
    up: [0, 1, 0],
    height: h,
    aspect: w / h,
    shift: [0, 0],
  };
}

export function newCanvas(p: Project, word: string, size: Vec2, pose: Pose, more: Partial<Canvas> = {}): Canvas {
  const name = more.name ?? nextName(p, word);
  return {
    id: canvasId(name),
    name,
    caption: null,
    base: null,
    size,
    pose,
    host: null,
    guides: [],
    review: { status: "open", by: null, at: null },
    created: now(),
    strokes: [],
    notes: [],
    slides: [],
    ...more,
  };
}

/** Whether nobody has drawn or written on a canvas. */
export const isEmpty = (c: Canvas) => !c.strokes.length && !c.notes.length;

/** Whether a project is as a new one is: only blank sheets, and nobody has drawn or written on them. */
export const isUntouched = (p: Project) => p.bases.every((b) => b.kind === "blank") && p.canvases.every(isEmpty);

/** Whether a project is one blank sheet that nobody has drawn or written on, which is where the app starts. */
export function isBlankSheet(p: Project): boolean {
  const [c, ...more] = p.canvases;
  return !!c && !more.length && isEmpty(c) && p.bases.some((b) => b.id === c.base && b.kind === "blank");
}

/** Layers whose ink shows, bottom to top. */
export const visibleLayers = (p: Project) => p.layers.filter((l) => l.visible);

/** A canvas's strokes in stacking order: by layer, then by when they were drawn. */
export function stacked(p: Project, c: Canvas, layers: Layer[] = visibleLayers(p)): Stroke[] {
  if (layers.length === 1) return c.strokes.filter((s) => s.layer === layers[0].id);
  return layers.flatMap((l) => c.strokes.filter((s) => s.layer === l.id));
}
