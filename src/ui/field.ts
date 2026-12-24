/** The text field of the open note, laid where its words will show. */

import type { App } from "../app.ts";
import { noteLayout } from "../core/notes.ts";
import { h } from "./dom.ts";

/** Screen pixels: text is never smaller than this while typing, however far the view is zoomed out. */
const READABLE = 13;

export class NoteField {
  private app: App;
  private root: HTMLElement;
  private field: HTMLTextAreaElement | null = null;
  /** The id of the note the field is for. */
  private id = "";

  constructor(app: App, root: HTMLElement) {
    this.app = app;
    this.root = root;
  }

  /** Opens, moves or closes the field to match the app. */
  place() {
    const open = this.app.note;
    if (this.field && this.id !== open?.note.id) {
      const old = this.field;
      this.field = null;
      old.remove();
    }
    const c = this.app.canvas;
    if (!open || !c) return;
    const fresh = !this.field;
    const field = (this.field ??= this.make(open.note.text));
    this.id = open.note.id;

    const { scale, x, y } = this.app.zoom;
    const { note } = open;
    const { anchor, box, x: edge } = noteLayout(note, c.size);
    field.style.fontSize = `${Math.max(READABLE, note.size * scale)}px`;
    field.style.textAlign = anchor === "start" ? "left" : "right";
    const [w, tall] = [field.offsetWidth, field.offsetHeight];
    const [W, H] = this.app.window;
    const left = edge * scale + x - (anchor === "end" ? w : 0);
    // Above the pin the field grows upward, below it downward.
    const top = box[1] > note.at[1] ? box[1] * scale + y : box[3] * scale + y - tall;
    field.style.left = `${Math.max(8, Math.min(W - w - 8, left))}px`;
    field.style.top = `${Math.max(8, Math.min(H - tall - 8, top))}px`;
    if (fresh) {
      field.focus({ preventScroll: true });
      field.setSelectionRange(field.value.length, field.value.length);
    }
  }

  private make(text: string) {
    const field = h("textarea", {
      className: "writing", rows: 1, value: text, placeholder: "Note", "aria-label": "Note", spellcheck: false,
      oninput: () => {
        const open = this.app.note;
        if (!open) return;
        open.note.text = field.value;
        this.app.repaint();
      },
      onkeydown: (e: KeyboardEvent) => {
        if (e.key !== "Enter" && e.key !== "Escape") return;
        // The app's own handling of these keys would take focus off the field.
        e.stopPropagation();
        if (e.isComposing || (e.key === "Enter" && e.shiftKey)) return;
        e.preventDefault();
        this.app.closeNote(e.key === "Enter");
      },
      onblur: () => {
        if (this.field === field) this.app.closeNote();
      },
    });
    this.root.append(field);
    return field;
  }
}
