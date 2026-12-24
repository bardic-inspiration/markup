/** Draws notes on 2D canvases: black words with a white halo beside a small dot. No card, no color. */

import { fromNdc, project } from "../core/camera.ts";
import type { Note, Pose, Vec2 } from "../core/model.ts";
import { type NoteLayout, noteLayout, type Spot, stackNotes } from "../core/notes.ts";

const font = (size: number) => `400 ${size}px 'Host Grotesk Variable', sans-serif`;

/** A canvas draws with what is loaded, and a font loads only once something on the page needs it. */
export const loadNoteFont = (notes: Note[]) => document.fonts.load(font(16), notes.map((n) => n.text).join());

export function drawPin(ctx: CanvasRenderingContext2D, { at: [x, y], size }: Pick<Note, "at" | "size">) {
  ctx.beginPath();
  ctx.arc(x, y, size * 0.2, 0, Math.PI * 2);
  ctx.lineWidth = size * 0.24;
  ctx.strokeStyle = "#fff";
  ctx.stroke();
  ctx.fillStyle = "#000";
  ctx.fill();
}

function drawWords(ctx: CanvasRenderingContext2D, { lines, x, y, step, anchor }: NoteLayout, size: number) {
  ctx.lineJoin = "round";
  ctx.textBaseline = "alphabetic";
  ctx.font = font(size);
  ctx.textAlign = anchor === "start" ? "left" : "right";
  ctx.lineWidth = size * 0.28;
  ctx.strokeStyle = "#fff";
  ctx.fillStyle = "#000";
  // Every halo first, so none covers the line above it.
  lines.forEach((line, i) => ctx.strokeText(line, x, y + i * step));
  lines.forEach((line, i) => ctx.fillText(line, x, y + i * step));
}

/** `open` is the note being typed: its pin shows, and the field has its words. */
export function drawNotes(ctx: CanvasRenderingContext2D, size: Vec2, notes: Note[], open?: string) {
  ctx.save();
  for (const n of notes) {
    drawPin(ctx, n);
    if (n.id !== open) drawWords(ctx, noteLayout(n, size), n.size);
  }
  ctx.restore();
}

/** Text height of a note on screen: of a new one on a canvas, and of every one in the model. */
export const NOTE_SIZE = 15;

/** A note in the model as it shows on screen. */
export interface ShownNote {
  spot: Spot;
  /** Pin, in window pixels. */
  at: Vec2;
  /** Its words, moved clear of the others. */
  layout: NoteLayout;
  moved: boolean;
}

let ruler: CanvasRenderingContext2D | null = null;

/** The notes in the model that a view has on screen, at one size at any distance. */
export function layNotes(spots: Spot[], view: Pose, window: Vec2): ShownNote[] {
  const seen = spots.flatMap((spot) => {
    const n = project(view, spot.at);
    if (!n || Math.abs(n[0]) > 1 || Math.abs(n[1]) > 1) return [];
    const at = fromNdc(window, n);
    const layout = noteLayout({ at, text: spot.note.text, size: NOTE_SIZE }, window);
    // Words must not cover each other, so their width is measured, not guessed.
    ruler ??= document.createElement("canvas").getContext("2d")!;
    ruler.font = font(NOTE_SIZE);
    const wide = Math.max(...layout.lines.map((l) => ruler!.measureText(l).width));
    const [x0, top, x1, bottom] = layout.box;
    layout.box = layout.anchor === "start" ? [x0, top, x0 + wide, bottom] : [x1 - wide, top, x1, bottom];
    return [{ spot, at, layout }];
  });
  const moves = stackNotes(seen.map(({ at, layout }) => ({ at, box: layout.box })), NOTE_SIZE * 0.25);
  return seen.map(({ spot, at, layout }, i) => {
    const dy = moves[i];
    const [x0, y0, x1, y1] = layout.box;
    return { spot, at, moved: dy !== 0, layout: { ...layout, y: layout.y + dy, box: [x0, y0 + dy, x1, y1 + dy] } };
  });
}

export function drawModelNotes(ctx: CanvasRenderingContext2D, notes: ShownNote[]) {
  ctx.save();
  // Leaders first, so they run under all words.
  for (const { at, layout, moved } of notes) {
    if (!moved) continue;
    const [x0, y0, x1, y1] = layout.box;
    ctx.beginPath();
    ctx.moveTo(...at);
    ctx.lineTo(layout.anchor === "start" ? x0 : x1, y0 > at[1] ? y0 : y1);
    ctx.lineWidth = 0.75;
    ctx.strokeStyle = "#000";
    ctx.stroke();
  }
  for (const { at, layout } of notes) {
    drawPin(ctx, { at, size: NOTE_SIZE });
    drawWords(ctx, layout, NOTE_SIZE);
  }
  ctx.restore();
}

/** The note on top whose words or pin are under a point. */
export function shownNoteAt(notes: ShownNote[], [x, y]: Vec2): ShownNote | null {
  const hit = ({ at, layout: { box } }: ShownNote) =>
    Math.hypot(at[0] - x, at[1] - y) <= NOTE_SIZE * 0.6 || (x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3]);
  return notes.findLast(hit) ?? null;
}
