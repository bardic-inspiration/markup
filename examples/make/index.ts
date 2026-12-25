/**
 * Builds the example projects: the models, and the markups on them.
 *   npm run examples
 * The picture of each view is drawn by the app. See the README.
 */

import { type Canvas, type Model, newProject, type Pose, type Project, type Stroke, type Vec2, type Vec3 } from "../../src/core/model.ts";
import { assignDrawings } from "../../src/core/drawings.ts";
import { about } from "../../src/core/notes.ts";
import { type Files, projectFiles } from "../../src/core/format.ts";
import { BACK, chair, HALF, SEAT } from "./chair.ts";
import { BAR, COURT, FLOOR, library, TREES } from "./library.ts";
import { Pen, type Style } from "./pen.ts";
import { glb } from "./solids.ts";

const SIZE: Vec2 = [1600, 1000];
const BEGAN = "2026-12-22T09:00:00.000Z";
const INK = { black: "#000000", red: "#c8102e", blue: "#0a3a82", green: "#0b6b4f", amber: "#b8661b", gray: "#6b7078" };
const ADA = { id: "author-ada", name: "Ada", color: INK.red };
const BEN = { id: "author-ben", name: "Ben", color: INK.green };

const eye = (position: Vec3, target: Vec3, fov_deg: number): Pose => ({
  projection: "perspective", position, target, up: [0, 0, 1], fov_deg, aspect: SIZE[0] / SIZE[1], shift: [0, 0],
});
const flat = (position: Vec3, target: Vec3, up: Vec3, height: number): Pose => ({
  projection: "parallel", position, target, up, height, aspect: SIZE[0] / SIZE[1], shift: [0, 0],
});

const layer = (id: string, name: string, more = {}) =>
  ({ id: `layer-${id}`, name, kind: "topic" as const, group: null, visible: true, created: BEGAN, ...more });

/** A few typed words, pinned by the author of the ink they are written in. */
type Typed = [text: string, at: Vec2, style: Style];

function view(id: string, name: string, caption: string, pose: Pose, status: Canvas["review"]["status"], strokes: Stroke[], typed: Typed[] = []): Canvas {
  const review = { status, by: status === "open" ? null : BEN.name, at: status === "open" ? null : BEGAN };
  return assignDrawings({ id: `view-${id}`, name, caption, base: null, size: SIZE, pose, host: null, guides: [], review, created: BEGAN, strokes, notes: typed.map(([text, at, style], i) => (
    { id: `note-${id}-${i + 1}`, layer: style.layer, author: style.author, time: BEGAN, text, at, size: 22, drawing: null }
  )), slides: [] });
}

function project(id: string, name: string, more: Pick<Project, "layers" | "canvases">): Project {
  const model: Model = { id: `model-${id}`, kind: "model", name, file: `bases/${id}.glb`, up_axis: "Y" };
  const p = { ...newProject(name), id: `project-example-${id}`, created: BEGAN, modified: BEGAN, authors: [ADA, BEN], bases: [model], ...more };
  // Each note is about the drawing by its pin, and on its layer, as if put down with the Note tool.
  const canvases = p.canvases.map((c) => ({ ...c, notes: c.notes.map((n) => ({ ...n, ...about(p, c, n.at, n.layer) })) }));
  return { ...p, canvases };
}

const add = (a: Vec2, b: Vec2): Vec2 => [a[0] + b[0], a[1] + b[1]];

/* The library */

const L = { building: "layer-building", landscape: "layer-landscape", people: "layer-people" };
const building: Style = { layer: L.building, author: ADA.id, color: INK.red, width: 3 };
const landscape: Style = { layer: L.landscape, author: BEN.id, color: INK.green, width: 2.4 };
const people: Style = { layer: L.people, author: ADA.id, color: INK.black, width: 2 };

/** A loose crown over one of the model's bare trees. */
function leaf(pen: Pen, i: number, style: Style, more: Partial<Style> = {}) {
  const { at: [x, y, z], scale } = TREES[i];
  const [foot, top] = [pen.at([x, y, z]), pen.at([x, y, z + 8.7 * scale])];
  const tall = foot[1] - top[1];
  pen.crown([top[0], foot[1] - tall * 0.66], tall * 0.44, { ...style, ...more });
}

function approach(): Canvas {
  const pose = eye([-33, -36, 1.9], [-2.6, -9.5, 6.6], 41);
  const pen = new Pen({ pose, size: SIZE }, 101, "2026-12-22T09:05:00.000Z", building);
  // The reading room, pushed out over the steps.
  const [x0, x1] = [BAR.x, BAR.x + BAR.w];
  const [y0, y1, z0, z1] = [BAR.y - 3.4, BAR.y, BAR.z, BAR.z + BAR.h];
  pen.trace([[x0, y1 + 2, z1], [x0, y0, z1]], { width: 4 });
  pen.trace([[x0, y1 + 1.4, z0], [x0, y0, z0]], { width: 4 });
  pen.trace([[x1, y1, z1], [x1, y0, z1]]);
  pen.trace([[x0, y0, z1], [x1, y0, z1]], { width: 4 });
  pen.trace([[x1, y0, z1], [x1, y0, z0]], { width: 4 });
  pen.trace([[x1, y0, z0], [x0, y0, z0]], { width: 4 });
  pen.trace([[x0, y0, z0], [x0, y0, z1]], { width: 4 });
  pen.hatch([[x0, y1, z1], [x0, y0, z1], [x0, y0, z0], [x0, y1, z0]].map((p) => pen.at(p as Vec3)), 8, { width: 1.3 });
  for (const t of [1 / 3, 2 / 3]) pen.trace([[x0 + BAR.w * t, y0, z1], [x0 + BAR.w * t, y0, z0]], { width: 1.8 });
  const roof = pen.at([x0, y0 + 5, z1]);
  pen.note(["Push the reading room", "out 3 m over the steps"], [roof[0] - 560, roof[1] - 42], 20);
  pen.arrow([[roof[0] - 208, roof[1] - 34], [roof[0] - 120, roof[1] - 58], [roof[0] - 12, roof[1] - 14]], { width: 2.4 });
  // The pier goes.
  const [px, p0, p1] = [BAR.x + BAR.w / 2 - 0.2, BAR.y + 2.6, BAR.y + 6.2];
  pen.trace([[px, p0 - 0.6, 0.2], [px, p1 + 0.7, z0 - 0.4]], { width: 4.5 });
  pen.trace([[px, p0 - 0.5, z0 - 0.3], [px, p1 + 0.5, 0.3]], { width: 4.5 });
  const foot = pen.at([px, p0, 0]);
  pen.note(["Lose the pier.", "Hang it from the roof"], [foot[0] + 88, foot[1] + 52], 20);
  pen.arrow([[foot[0] + 80, foot[1] + 72], [foot[0] + 44, foot[1] + 62], [foot[0] + 14, foot[1] + 16]], { width: 2.4 });

  pen.style = landscape;
  for (const i of [1, 2, 4]) leaf(pen, i, landscape);
  // Reeds along the water.
  const reeds = 34;
  for (let i = 0; i < reeds; i++) {
    const t = i / reeds;
    const [x, y] = [1090 + t * 440 + Math.sin(i * 5.1) * 9, 962 - t * 22 + Math.sin(i * 2.7) * 7];
    const h = 34 + 20 * Math.sin(i * 3.3);
    pen.curve([[x, y], [x + 3 + Math.sin(i) * 5, y - h * 0.6], [x + 12 * Math.sin(i * 1.7), y - h]], { width: 1.7 });
  }
  pen.note(["Reeds to the edge"], [800, 938], 17);

  pen.style = people;
  const stand = (x: number, y: number, z: number, more: Partial<Style> = {}, lean = 0) => {
    const [a, b] = [pen.at([x, y, z]), pen.at([x, y, z + 1.72])];
    pen.person(a, a[1] - b[1], more, lean);
  };
  stand(-19.8, -16.4, 0);
  stand(-18.4, -16.9, 0, {}, 0.02);
  stand(1, -13.2, 0);
  stand(4.4, -11.6, 0.4, {}, -0.03);
  stand(-26.6, -24, 0, { width: 2.6 }, 0.03);
  return view("approach", "Courtyard approach", "Longer reach, no pier", pose, "open", pen.strokes, [
    ["Carry the fins round the new end", [1172, 300], building],
  ]);
}

function court(): Canvas {
  const pose = eye([-0.5, -5.2, 2.7], [9, 8, 2.9], 60);
  const pen = new Pen({ pose, size: SIZE }, 211, "2026-12-22T09:22:00.000Z", { ...landscape, color: INK.blue });
  const { x, y } = COURT;
  const ring = (r: number, z: number, from = 0, to = 1, n = 26): Vec3[] =>
    Array.from({ length: n + 1 }, (_, i) => {
      const a = (from + ((to - from) * i) / n) * Math.PI * 2;
      return [x + Math.cos(a) * r, y + Math.sin(a) * r, z];
    });
  // A skin of water round the bench.
  pen.flow(ring(5.3, COURT.floor, 0.55, 1.56), { width: 3 });
  for (let i = 0; i < 24; i++) {
    const r = 2.9 + ((i * 0.83) % 2.2);
    const from = (i * 0.381) % 1;
    pen.flow(ring(r, COURT.floor, from, from + 0.035 + 0.02 * Math.sin(i), 5), { width: 1.7 });
  }
  pen.note(["Water, 40 mm deep.", "It throws light on the ceiling"], [1000, 878], 20);
  pen.arrow([[1066, 864], [1052, 842], [1016, 826]], { width: 2.4 });
  // Sun through the round opening.
  pen.style = { ...building, color: INK.amber };
  for (const d of [-1.6, 0, 1.6]) {
    pen.trace([[x - 4 + d, y - 1, 7], [x - 0.7 + d, y + 3.4, 1]], { line: "dashed", width: 2 });
  }
  pen.style = landscape;
  const crown = pen.at([x, y, 4.7]);
  pen.crown(crown, 168, { width: 2.8 }, 15);
  pen.note(["One big multi-stem birch"], [crown[0] + 188, crown[1] - 128], 17);

  pen.style = { ...people, width: 2.6 };
  const seat = (a: number, lean: number) => {
    const at: Vec3 = [x + Math.cos(a) * 2, y + Math.sin(a) * 2, COURT.floor + 0.42];
    const [b, t] = [pen.at(at), pen.at([at[0], at[1], at[2] + 0.92])];
    const h = b[1] - t[1];
    const p = (u: number, v: number): Vec2 => [b[0] + u * h, b[1] - v * h];
    pen.curve([p(0.03 + lean, 1), p(-0.1 + lean, 0.92), p(-0.06 + lean, 0.77), p(0.08 + lean, 0.79), p(0.1 + lean, 0.92), p(lean, 1.01)]);
    pen.curve([p(-0.03 + lean, 0.75), p(-0.22, 0.55), p(-0.22, 0.05), p(0.1, -0.02), p(0.36, 0.02), p(0.38, -0.44)]);
    pen.curve([p(0.05 + lean, 0.74), p(0.2, 0.52), p(0.14, 0.12), p(0.34, 0.1)]);
  };
  seat(-2.1, 0.02);
  seat(-1.72, -0.03);
  const [a, b] = [pen.at([11.4, 0.2, FLOOR]), pen.at([11.4, 0.2, FLOOR + 1.72])];
  pen.person(a, a[1] - b[1]);
  return view("court", "Inside the court", "Water, one tree, a round bench", pose, "accepted", pen.strokes, [
    ["Still water, no jets", [274, 718], { ...landscape, color: INK.blue }],
  ]);
}

function plan(): Canvas {
  const pose = flat([0, 0, 120], [0, 0, 0], [0, 1, 0], 76);
  const pen = new Pen({ pose, size: SIZE }, 307, "2026-12-22T09:41:00.000Z", landscape);
  const on = (x: number, y: number): Vec2 => pen.at([x, y, 0]);
  // The walk, from the jetty round to the steps and on to the road.
  const walk = (o: number): Vec2[] => [on(23 + o, -13), on(21.5 + o * 0.5, -15.5 - o), on(13, -16.8 - o), on(1, -16.6 - o), on(-18, -20 - o), on(-31, -15.5 - o), on(-44, -13.5 - o)];
  pen.curve(walk(0), { width: 3 });
  pen.curve(walk(2.4), { width: 3 });
  for (let i = 0; i < 5; i++) pen.crown(on(-33.5 + i * 6.4, -26.2 - Math.sin(i * 1.4) * 1.6), 27 + (i % 2) * 5, { width: 2 }, 8);
  for (const i of [0, 1, 2, 3, 4, 5]) pen.crown(on(TREES[i].at[0], TREES[i].at[1]), 40 * TREES[i].scale, { width: 2.2 }, 10);
  pen.note(["Birch, 5 off"], [on(-37, 0)[0], on(0, -31)[1]], 17);
  pen.note(["Main walk"], on(-41.5, -20.4), 17);

  pen.style = { ...building, width: 3 };
  pen.trace([[BAR.x, BAR.y, 11], [BAR.x, BAR.y - 3.4, 11], [BAR.x + BAR.w, BAR.y - 3.4, 11], [BAR.x + BAR.w, BAR.y, 11]], { width: 4 });
  const [p, q] = [on(BAR.x, BAR.y), on(BAR.x + BAR.w, BAR.y - 3.4)];
  pen.hatch([p, [q[0], p[1]], q, [p[0], q[1]]], 9, { width: 1.3 });
  pen.note(["+3 m"], add([p[0], q[1]], [-66, -30]), 19);
  // What you see from the court.
  pen.style = { ...building, color: INK.blue };
  pen.trace([[COURT.x, COURT.y, 0], [16, -33, 0]], { line: "dashed", width: 2.4 });
  pen.trace([[COURT.x, COURT.y, 0], [-2.4, -33, 0]], { line: "dashed", width: 2.4 });
  pen.curve([on(-1.3, -27.6), on(3.5, -29), on(9, -29), on(14.5, -27.2)], { width: 2.4 });
  pen.note(["Keep this open", "to the water"], add(on(3.2, -30), [-26, 6]), 17);
  return view("plan", "Site plan", "The walk and the planting", pose, "open", pen.strokes, [
    ["Jetty stays as it is", [1112, 876], landscape],
  ]);
}

/* The chair */

function chairViews(): Canvas[] {
  const fit: Style = { layer: "layer-fit", author: ADA.id, color: INK.red, width: 3 };
  const head: Style = { layer: "layer-head", author: BEN.id, color: INK.blue, width: 3 };
  const arm: Style = { layer: "layer-pads", author: BEN.id, color: INK.green, width: 3 };
  const back = (t: number): [number, number] => [BACK.foot[0] + (BACK.head[0] - BACK.foot[0]) * t, BACK.foot[1] + (BACK.head[1] - BACK.foot[1]) * t];

  const corner = eye([-1.75, -2.3, 1.16], [0.06, -0.03, 0.45], 24.5);
  const a = new Pen({ pose: corner, size: SIZE }, 401, "2026-12-22T10:05:00.000Z", fit);
  // Tone on the seat edge, and how far it gives.
  const front = (u: number, drop: number): Vec3 => [(u * 2 - 1) * HALF, -0.2, SEAT - drop * (1 - (u * 2 - 1) ** 2)];
  const sag = Array.from({ length: 13 }, (_, i) => front(i / 12, 0.075));
  a.flow(sag, { line: "dashed", width: 2.6 });
  const low = a.at(front(0.5, 0.075));
  a.note(["Let the seat give 30 mm", "before the tube flexes"], [low[0] + 330, low[1] + 60], 19);
  a.arrow([[low[0] + 318, low[1] + 70], [low[0] + 170, low[1] + 74], [low[0] + 26, low[1] + 10]], { width: 2.4 });
  a.trace([[-0.2, 0.3, 0.0125], [0.2, 0.3, 0.0125]], { width: 4 });
  const cross = a.at([-0.2, 0.3, 0.0125]);
  a.note(["Add a glide here.", "It rocks on stone"], [cross[0] - 330, cross[1] - 64], 19);
  a.arrow([[cross[0] - 66, cross[1] - 44], [cross[0] - 40, cross[1] - 40], [cross[0] - 8, cross[1] - 10]], { width: 2.4 });
  a.style = head;
  const [y0, z0] = back(0.98);
  const [y1, z1] = back(1.42);
  const pad = (x: number, t: number, o = 0): Vec3 => [x, y0 + (y1 - y0) * t - o, z0 + (z1 - z0) * t];
  a.flow([pad(-0.2, 0.1), pad(-0.215, 0.5), pad(-0.18, 0.95), pad(0, 1.02), pad(0.18, 0.95), pad(0.215, 0.5), pad(0.2, 0.1), pad(0, 0.04), pad(-0.2, 0.1), pad(-0.214, 0.3)], { width: 3.6 });
  for (const t of [0.3, 0.52, 0.74]) a.flow([pad(-0.205, t), pad(0, t - 0.05), pad(0.205, t)], { width: 1.8 });
  for (const x of [-0.13, 0.13]) a.trace([pad(x, 0.06), [x, back(0.86)[0], back(0.86)[1]]], { width: 2.6 });
  const top = a.at(pad(0.2, 0.7));
  a.note(["Headrest slides", "on two flat bars"], [top[0] + 96, top[1] - 34], 19);
  a.arrow([[top[0] + 88, top[1] - 14], [top[0] + 50, top[1] - 16], [top[0] + 14, top[1] - 2]], { width: 2.4 });
  a.style = arm;
  for (const s of [-1, 1]) {
    const x = s * (HALF + 0.052);
    a.flow([[x - 0.035, 0.19, 0.722], [x - 0.04, 0, 0.71], [x - 0.03, -0.17, 0.694], [x + 0.03, -0.17, 0.694], [x + 0.04, 0, 0.71], [x + 0.035, 0.19, 0.722], [x - 0.02, 0.2, 0.722]], { width: 3 });
  }

  const profile = flat([-4, 0, 0.5], [0, 0, 0.5], [0, 0, 1], 1.32);
  const b = new Pen({ pose: profile, size: SIZE }, 509, "2026-12-22T10:21:00.000Z", fit);
  const at = (y: number, z: number): Vec2 => b.at([HALF, y, z]);
  const dim = (p: Vec2, q: Vec2, label: string, where: Vec2) => {
    b.ruled(p, q, { width: 1.6 });
    for (const e of [p, q]) b.ruled([e[0] - 7, e[1] + 7], [e[0] + 7, e[1] - 7], { width: 2.6 });
    b.note([label], where, 19);
  };
  dim(at(-0.62, 0), at(-0.62, SEAT), "455", add(at(-0.62, SEAT / 2), [18, -10]));
  dim(at(0.66, 0), at(0.66, BACK.head[1] + 0.0125), "870", add(at(0.66, 0.44), [-68, -10]));
  dim(at(-0.448, -0.075), at(0.3125, -0.075), "760", add(at(-0.07, -0.075), [-22, 14]));
  // How it moves when someone sits down.
  const give = (p: [number, number][]) => b.curve(p.map(([y, z]) => at(y, z)), { line: "dashed", width: 2.6 });
  give([[0.425, 0.83], [0.34, 0.62], [0.25, 0.425], [0.1, 0.4], [-0.17, 0.425], [-0.33, 0.37], [-0.42, 0.26], [-0.44, 0.17]]);
  b.arrow([at(0.375, 0.9), at(0.42, 0.895), at(0.458, 0.862)], { width: 3 });
  b.note(["25 mm of spring"], add(at(0.5, 0.96), [-196, -6]), 19);
  // Whoever is sitting in it.
  const sitter: Partial<Style> = { color: INK.gray, width: 2.4 };
  b.line([at(-0.72, -0.004), at(0.78, -0.004)], { color: INK.gray, width: 3 });
  b.curve(Array.from({ length: 13 }, (_, i): Vec2 => {
    const a = 0.6 + (i / 12) * 6.7;
    return at(0.2 + Math.cos(a) * 0.066, 1.02 + Math.sin(a) * 0.086);
  }), sitter);
  b.curve([[0.235, 0.95], [0.285, 0.87], [0.275, 0.7], [0.2, 0.54], [0.1, 0.49], [-0.2, 0.525], [-0.33, 0.5], [-0.37, 0.4], [-0.36, 0.2], [-0.39, 0.04], [-0.5, 0.012]].map(([y, z]) => at(y, z)), sitter);
  b.curve([[0.165, 0.945], [0.11, 0.86], [0.08, 0.7], [0.04, 0.63], [-0.2, 0.63], [-0.36, 0.6], [-0.44, 0.5], [-0.46, 0.3], [-0.45, 0.1], [-0.53, 0.045], [-0.5, 0.012]].map(([y, z]) => at(y, z)), sitter);
  b.curve([[0.19, 0.86], [0.17, 0.75], [0.06, 0.715], [-0.12, 0.7], [-0.19, 0.69]].map(([y, z]) => at(y, z)), sitter);
  b.style = head;
  const rest = (t: number, o: number) => at(back(t)[0] - o, back(t)[1] + o * 0.35);
  b.curve([rest(1.02, 0.012), rest(1.04, 0.045), rest(1.2, 0.055), rest(1.38, 0.04), rest(1.42, 0.01), rest(1.36, -0.012), rest(1.04, -0.006), rest(1.0, 0.014)], { width: 3.4 });
  return [
    view("corner", "Three-quarter", "Seat, glides and a headrest", corner, "open", a.strokes),
    view("side", "Side, seated", "Sizes and spring", profile, "open", b.strokes),
  ];
}

export async function examples(): Promise<Record<string, Files>> {
  const made = {
    library: [library(), project("library", "Courtyard library", {
      layers: [layer("people", "People"), layer("landscape", "Landscape"), layer("building", "Building")],
      canvases: [approach(), court(), plan()],
    })],
    chair: [chair(), project("chair", "Cantilever chair", {
      layers: [
        layer("fit", "Comfort"),
        layer("pads", "Option B, wide arms", { kind: "option", group: "options", visible: false }),
        layer("head", "Option A, headrest", { kind: "option", group: "options" }),
      ],
      canvases: chairViews(),
    })],
  } as const;
  const out: Record<string, Files> = {};
  for (const [name, [parts, p]] of Object.entries(made)) {
    out[name] = projectFiles(p).set(`bases/${name}.glb`, await glb([...parts]));
  }
  return out;
}
