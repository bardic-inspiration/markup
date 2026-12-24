import type { App } from "../app.ts";
import * as edit from "../core/edit.ts";
import { typing } from "../canvas/input.ts";
import { shortcuts } from "./dialogs.ts";
import type { Ui } from "./ui.ts";

export function bindKeys(app: App, ui: Ui) {
  const tool = (t: App["tool"]) => () => {
    app.tool = t;
    if (t !== "select") app.selection = new Set();
  };
  const weigh = (k: number) => () =>
    app.setPen({ width: Math.min(40, Math.max(0.5, Math.round(app.pen.width * k * 10) / 10)) });

  const command: Record<string, () => unknown> = {
    n: () => app.newFile(),
    o: () => app.openDialog(),
    s: () => app.save(),
    e: () => ui.exportDialog(),
    z: () => app.undo(),
    y: () => app.redo(),
    Z: () => app.redo(),
  };
  const anywhere: Record<string, () => unknown> = {
    Tab: () => app.toggle(),
    PageUp: () => app.step(-1),
    PageDown: () => app.step(1),
    "0": () => app.fit(),
    i: () => app.toggleInk(),
    "?": () => shortcuts(),
  };
  const drawing: Record<string, () => unknown> = {
    p: tool("pen"),
    b: tool("pen"),
    e: tool("erase"),
    s: tool("select"),
    n: tool("note"),
    l: () => {
      app.ruler = !app.ruler;
      app.tool = "pen";
    },
    g: () => ui.toggleGuides(),
    "[": weigh(1 / 1.25),
    "]": weigh(1.25),
    Delete: () => app.edit((p, id) => edit.removeStrokes(p, id, app.selection)),
    Backspace: () => app.edit((p, id) => edit.removeStrokes(p, id, app.selection)),
  };

  // The app runs in a web view, whose own shortcuts would reload or print it. Editing keys stay.
  addEventListener("keydown", (e) => {
    const editing = (e.ctrlKey || e.metaKey) && /^[acvxz]$/i.test(e.key);
    if (/^F(3|5|7)$/.test(e.key) || ((e.ctrlKey || e.metaKey) && e.key.length === 1 && !editing)) e.preventDefault();
  });
  addEventListener("contextmenu", (e) => {
    if (!typing(e)) e.preventDefault();
  });
  addEventListener("wheel", (e) => e.ctrlKey && e.preventDefault(), { passive: false });

  addEventListener("keydown", (e) => {
    if (document.querySelector("dialog[open]")) return;
    if (e.key === "Escape") {
      if (ui.isOpen) ui.open(null);
      else if (app.nudge) app.endNudge();
      else {
        app.selection = new Set();
        app.repaint();
        app.refresh();
      }
      (document.activeElement as HTMLElement | null)?.blur();
      return;
    }
    if (typing(e)) {
      if (e.key === "Enter") (e.target as HTMLElement).blur();
      // Only a note is typed while one is open. Saving keeps it.
      const saving = (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "s";
      if (saving && app.note && !e.repeat && !e.isComposing) void app.save();
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      const act = command[e.shiftKey ? e.key.toUpperCase() : e.key.toLowerCase()] ?? null;
      if (!act) return;
      e.preventDefault();
      if (!e.repeat || "zyZ".includes(e.key)) void act();
      return;
    }
    if (e.altKey) return;
    // Inside an open panel, Tab moves between its controls.
    if (e.key === "Tab" && (ui.isOpen || document.activeElement?.closest("#ui"))) return;
    const ink = /^[1-9]$/.test(e.key) && app.mode === "draw" ? app.project.palette[Number(e.key) - 1] : null;
    const act = ink ? () => app.setPen({ color: ink }) : (anywhere[e.key] ?? anywhere[e.key.toLowerCase()] ?? (app.mode === "draw" ? drawing[e.key.toLowerCase()] ?? drawing[e.key] : undefined));
    if (!act) return;
    e.preventDefault();
    if (e.repeat && !"[]".includes(e.key)) return;
    void act();
    app.repaint();
    app.refresh();
  });
}
