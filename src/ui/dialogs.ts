/** Export, preferences and shortcuts. */

import type { App } from "../app.ts";
import { FORMATS, type Format } from "../core/export/index.ts";
import { h, ICONS, svg } from "./dom.ts";

export function openDialog(title: string, body: Node, actions: Node[]): HTMLDialogElement {
  const dialog: HTMLDialogElement = h("dialog", { "aria-label": title },
    h("header", {},
      h("h2", {}, title),
      h("button", { className: "small", title: "Close", "aria-label": "Close", onclick: () => dialog.close() }, svg(ICONS.close, 16, 20)),
    ),
    body,
    actions.length > 0 && h("footer", {}, actions),
  );
  dialog.addEventListener("close", () => dialog.remove());
  dialog.addEventListener("pointerdown", (e) => {
    if (e.target === dialog) dialog.close();
  });
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

/** Remembered while the app runs. */
const chosen = { formats: new Set<Format>(["png", "pdf"]), folder: null as string | null };

export function exportDialog(app: App) {
  const p = app.project;
  const views = new Set(p.canvases.map((c) => c.id));
  const layers = new Set(p.layers.filter((l) => l.visible).map((l) => l.id));

  const check = (label: string, on: boolean, set: (on: boolean) => void, detail = "") =>
    h("label", { className: "check" },
      h("input", { type: "checkbox", checked: on, onchange: (e: Event) => { set((e.target as HTMLInputElement).checked); update(); } }),
      h("span", {}, label, detail && h("small", {}, detail)));
  const toggle = <T>(set: Set<T>, v: T) => (on: boolean) => void (on ? set.add(v) : set.delete(v));

  const go = h("button", { className: "main", autofocus: true }, "Export");
  const where = h("button", { className: "plain cut" });
  const note = h("p", { className: "note" });
  const update = () => {
    go.disabled = !chosen.formats.size || !views.size || !layers.size;
    where.textContent = chosen.folder ?? "Choose a folder…";
    const groups = p.layers.filter((l) => l.kind === "option" && layers.has(l.id));
    note.textContent = groups.length > 1 ? "Options are exported separately, never combined." : "";
  };
  where.addEventListener("click", async () => {
    chosen.folder = (await app.shell.pickFolder("Export to")) ?? chosen.folder;
    update();
  });
  go.addEventListener("click", async () => {
    if (app.shell.files && !chosen.folder) {
      chosen.folder = await app.shell.pickFolder("Export to");
      if (!chosen.folder) return;
    }
    dialog.close();
    await app.export({ formats: [...chosen.formats], views: [...views], layers: [...layers] }, chosen.folder);
  });

  const all = h("button", { className: "link", onclick: () => {
    const on = views.size < p.canvases.length;
    for (const box of list.querySelectorAll<HTMLInputElement>("input")) if (box.checked !== on) box.click();
  } }, "All or none");
  const list = h("div", { className: "scroll" }, p.canvases.map((c) => check(c.name, true, toggle(views, c.id), c.caption ?? "")));

  const dialog = openDialog("Export",
    h("div", { className: "export" },
      h("fieldset", {}, h("legend", {}, "Formats"),
        Object.entries(FORMATS).map(([f, { name, detail }]) =>
          check(name, chosen.formats.has(f as Format), toggle(chosen.formats, f as Format), detail))),
      h("div", {},
        h("fieldset", {}, h("legend", {}, "Views"), list, p.canvases.length > 3 && all),
        h("fieldset", {}, h("legend", {}, "Layers"), [...p.layers].reverse().map((l) => check(l.name, l.visible, toggle(layers, l.id))), note)),
    ),
    [app.shell.files ? where : h("span"), go]);
  dialog.classList.add("wide");
  update();
}

export function preferences(app: App) {
  const { config } = app;
  const level = h("output", {}, `${Math.round(config.pressure * 100)}%`);
  openDialog("Preferences",
    h("div", { className: "form" },
      h("label", {}, "Your name", h("input", {
        type: "text", value: config.author.name,
        onchange: (e: Event) => {
          const was = app.author.id === config.author.id;
          config.author = { ...config.author, name: (e.target as HTMLInputElement).value.trim() };
          if (was) app.setAuthor(config.author);
          app.keepConfig();
        },
      })),
      h("label", {}, "Pen pressure", h("span", { className: "inline" }, h("input", {
        type: "range", min: 0, max: 100, value: config.pressure * 100, className: "line",
        oninput: (e: Event) => {
          config.pressure = Number((e.target as HTMLInputElement).value) / 100;
          level.textContent = `${Math.round(config.pressure * 100)}%`;
          app.keepConfig();
        },
      }), level)),
      app.shell.configPath && h("p", { className: "note" },
        "Ink colors are listed in ", h("span", { className: "path" }, app.shell.configPath),
        ". Set palette_file there to share one palette from a file share."),
    ), []);
}

const KEYS: [string, string][] = [
  ["Tab", "Switch between draw and camera"],
  ["P", "Pen"],
  ["E", "Erase"],
  ["L, or hold Shift", "Straightedge"],
  ["S", "Select"],
  ["N", "Note"],
  ["Enter, Shift+Enter, Escape", "In a note: keep it, start a line, leave it as it was"],
  ["G", "Perspective guides"],
  ["I", "Ink in the model"],
  ["[ and ]", "Lineweight"],
  ["1 to 9", "Ink color"],
  ["Ctrl+Z, Ctrl+Y", "Undo, redo"],
  ["Right button or pen button", "Erase while held"],
  ["Wheel", "Zoom"],
  ["Space or middle button", "Slide the view"],
  ["Drag, Alt+drag", "In camera mode: orbit, look around"],
  ["W A S D, Q E", "In camera mode: walk, down and up"],
  ["Page Up, Page Down", "Previous and next view"],
  ["0", "Fit"],
];

export function shortcuts() {
  openDialog("Shortcuts", h("dl", { className: "keys" }, KEYS.map(([k, v]) => [h("dt", {}, k), h("dd", {}, v)])), []);
}
