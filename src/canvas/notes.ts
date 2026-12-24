/** Draws notes on 2D canvases: black words with a white halo beside a small dot. No card, no color. */

import type { Note, Vec2 } from "../core/model.ts";
import { noteLayout } from "../core/notes.ts";

export function drawPin(ctx: CanvasRenderingContext2D, { at: [x, y], size }: Pick<Note, "at" | "size">) {
  ctx.beginPath();
  ctx.arc(x, y, size * 0.2, 0, Math.PI * 2);
  ctx.lineWidth = size * 0.24;
  ctx.strokeStyle = "#fff";
  ctx.stroke();
  ctx.fillStyle = "#000";
  ctx.fill();
}

/** `open` is the note being typed: its pin shows, and the field has its words. */
export function drawNotes(ctx: CanvasRenderingContext2D, size: Vec2, notes: Note[], open?: string) {
  ctx.save();
  ctx.lineJoin = "round";
  ctx.textBaseline = "alphabetic";
  for (const n of notes) {
    drawPin(ctx, n);
    if (n.id === open) continue;
    const { lines, x, y, step, anchor } = noteLayout(n, size);
    ctx.font = `400 ${n.size}px 'Host Grotesk Variable', sans-serif`;
    ctx.textAlign = anchor === "start" ? "left" : "right";
    ctx.lineWidth = n.size * 0.28;
    ctx.strokeStyle = "#fff";
    ctx.fillStyle = "#000";
    // Every halo first, so none covers the line above it.
    lines.forEach((line, i) => ctx.strokeText(line, x, y + i * step));
    lines.forEach((line, i) => ctx.fillText(line, x, y + i * step));
  }
  ctx.restore();
}
