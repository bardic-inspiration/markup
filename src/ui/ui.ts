/** The interface around the drawing: one floating bar, a title block, a menu, and Export. */

import type { App, Prompts } from "../app.ts";
import type { Standard } from "../core/camera.ts";
import * as edit from "../core/edit.ts";
import { isEmpty, type Layer, type LayerKind, LINETYPES, type Model, newId, STATUSES, type Status, type Vec2 } from "../core/model.ts";
import { outlines, pathData } from "../ink/outline.ts";
import { h, ICONS, MARK, svg } from "./dom.ts";
import { NoteField } from "./field.ts";
import { exportDialog, openDialog, preferences, shortcuts } from "./dialogs.ts";

/** Projects that come with the app. Their files are packed by vite.config.ts. */
const EXAMPLES = [
  { file: "library", name: "Courtyard library", about: "A building on its site" },
  { file: "chair", name: "Cantilever chair", about: "Bent steel tube and leather" },
];

type Panel = "menu" | "pen" | "layers" | "erase" | "guides" | "look";

const STATUS: Record<Status, string> = { open: "Open", accepted: "Accepted", rejected: "Rejected", done: "Done" };
const LOOK: [Standard, string][] = [
  ["top", "Top"], ["back", "Back"], ["left", "Left"], ["right", "Right"], ["front", "Front"], ["corner", "Corner"],
];

/** A wave drawn by the ink engine, so the chip shows the real pen. */
function sample(app: App, w: number, height: number): SVGSVGElement {
  const n = 40;
  const width = Math.min(app.pen.width, height * 0.5);
  const points = Array.from({ length: n }, (_, i) => {
    const t = i / (n - 1);
    return [4 + t * (w - 8), height / 2 - Math.sin(t * Math.PI * 2) * (height * 0.2), 0.25 + 0.5 * Math.sin(t * Math.PI), 0];
  }).flat();
  const d = pathData(outlines({ points, width, line: app.pen.line, straight: false }));
  return svg(`<path stroke="none" fill="${app.pen.color}" d="${d}"/>`, [w, height]);
}

export class Ui implements Prompts {
  private app: App;
  private root: HTMLElement;
  private panel: Panel | null = null;
  /** The panel has only just opened, so it may move into place. */
  private opening = false;
  private top = h("header", { className: "top" });
  private bottom = h("footer", { className: "bottom" });
  private start = h("section", { className: "start", "aria-label": "Start" });
  private toast = h("p", { className: "toast", role: "status" });
  private progress = h("div", { className: "progress", role: "progressbar", "aria-label": "Working" });
  private toastTimer = 0;
  private due = 0;

  constructor(app: App, root: HTMLElement) {
    this.app = app;
    this.root = root;
    app.prompts = this;
    app.refresh = () => {
      this.due ||= requestAnimationFrame(() => {
        this.due = 0;
        this.render();
      });
    };
    const field = new NoteField(app, root);
    const repaint = app.repaint;
    app.repaint = () => {
      repaint();
      field.place();
    };
    this.start.append(...this.renderStart());
    root.append(this.start, this.top, this.bottom, this.toast, this.progress);
    addEventListener("pointerdown", (e) => {
      if (this.panel && !(e.target as Element).closest(".panel, [data-panel]")) this.open(null);
    }, true);
  }

  /* Prompts */

  say(message: string) {
    this.toast.textContent = message;
    this.toast.classList.add("on");
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toast.classList.remove("on"), 2600 + message.length * 45);
  }

  ask(title: string, body: string, buttons: { value: string; label: string }[]): Promise<string | null> {
    return new Promise((done) => {
      const dialog = openDialog(title, h("p", {}, body), [
        ...buttons.map((b, i) =>
          h("button", { className: i ? "plain" : "main", autofocus: !i, onclick: () => dialog.close(b.value) }, b.label),
        ),
      ]);
      dialog.addEventListener("close", () => done(dialog.returnValue || null));
    });
  }

  open(panel: Panel | null) {
    this.panel = this.panel === panel ? null : panel;
    this.opening = true;
    this.render();
    this.opening = false;
    if (this.panel) this.root.querySelector<HTMLElement>(".panel :is(button, input, select)")?.focus({ preventScroll: true });
  }
  get isOpen() {
    return this.panel !== null;
  }

  exportDialog = () => {
    this.panel = null;
    exportDialog(this.app);
  };

  /* Drawing it all */

  /** What a blank sheet says until someone draws on it. */
  private renderStart() {
    return [
      h("h1", {}, "Draw here, or drop in an image, a PDF or a 3D model."),
      h("div", {},
        h("p", {}, "Or open an example"),
        h("div", { className: "tries" }, EXAMPLES.map((e) =>
          h("button", { className: "try", onclick: () => void this.app.openExample(e.file) },
            h("img", { src: `examples/${e.file}.png`, alt: "", draggable: false }),
            h("b", {}, e.name), h("span", {}, e.about)))),
      ),
    ];
  }

  private render() {
    // Leave a field alone while someone is typing or dragging in it.
    const busy = document.activeElement;
    const kept = busy instanceof HTMLElement && busy.dataset.key && this.root.contains(busy) ? busy : null;
    const key = kept?.dataset.key;
    const place = kept instanceof HTMLInputElement && kept.type === "text" ? kept.selectionStart : null;
    const value = kept instanceof HTMLInputElement ? kept.value : null;

    this.top.replaceChildren(...this.renderTop());
    this.bottom.replaceChildren(...this.renderBottom());
    this.progress.classList.toggle("on", this.app.busy > 0);
    const c = this.app.canvas;
    const blank = this.app.sheet?.kind === "blank" && this.app.project.canvases.length === 1 && (!c || isEmpty(c));
    this.start.hidden = !(blank && this.app.mode === "draw" && !this.app.note);
    if (c && blank) {
      const { scale, x, y } = this.app.zoom;
      const [w, tall] = [c.size[0] * scale, c.size[1] * scale];
      Object.assign(this.start.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${tall}px` });
    }

    if (key) {
      const again = this.root.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`);
      if (again instanceof HTMLInputElement && value !== null && again.type === "text") again.value = value;
      again?.focus({ preventScroll: true });
      if (again instanceof HTMLInputElement && place !== null) again.setSelectionRange(place, place);
    }
  }

  private button(label: string, icon: string, on: boolean, act: () => void, more: Record<string, unknown> = {}) {
    return h("button", { className: "tool", title: label, "aria-label": label, "aria-pressed": String(on), onclick: act, ...more }, svg(icon));
  }

  private chip(panel: Panel, label: string, content: Node | string, body: () => Node, extra = "") {
    const on = this.panel === panel;
    return h(
      "div",
      { className: `holder ${extra}` },
      h("button", {
        className: "chip", title: label, "aria-label": label, "aria-expanded": String(on), "data-panel": panel, "data-key": `chip-${panel}`,
        onclick: () => this.open(panel),
      }, content),
      on && h("div", { className: this.panelClass(), role: "group", "aria-label": label }, body()),
    );
  }

  private panelClass = () => `panel${this.opening ? " in" : ""}`;

  private renderTop() {
    const { app } = this;
    return [
      this.chip("menu", "Project menu", h("span", { className: "project" }, svg(MARK, 40), h("span", { className: "cut" }, app.project.name), app.unsaved && h("i", { title: "Unsaved changes" })), () => this.menu(), "menu card"),
      h("button", { className: "chip card", onclick: this.exportDialog, title: "Export (Ctrl+E)" }, "Export"),
    ];
  }

  private menu() {
    const { app } = this;
    const item = (label: string, key: string, act: () => unknown) =>
      h("button", { className: "row", onclick: () => { this.open(null); void act(); } }, label, h("kbd", {}, key));
    const files = app.shell.files;
    return h("div", { className: "stack" },
      h("input", {
        type: "text", value: app.project.name, "aria-label": "Project name", "data-key": "project-name", className: "name",
        onchange: (e: Event) => app.rename((e.target as HTMLInputElement).value),
      }),
      item("New", "Ctrl+N", () => app.newFile()),
      item("Open…", "Ctrl+O", () => app.openDialog()),
      files && item("Open project folder…", "", () => app.openFolderDialog()),
      item(app.path ? "Save" : "Save…", "Ctrl+S", () => app.save()),
      files && item("Save a copy to send…", "", () => app.sendCopy()),
      app.project.bases.some((b) => b.kind !== "blank") && h("hr"),
      app.project.bases.filter((b) => b.kind !== "blank").map((b) =>
        h("div", { className: "row still" },
          h("span", { className: "cut" }, b.name),
          b.kind === "model" && this.upAxis(b),
          h("button", {
            className: "small", title: `Remove ${b.name}`, "aria-label": `Remove ${b.name}`,
            onclick: () => app.store.apply((p) => edit.removeBase(p, b.id)),
          }, svg(ICONS.close, 14, 20)),
        ),
      ),
      h("hr"),
      item("Preferences…", "", () => preferences(app)),
      item("Shortcuts", "?", () => shortcuts()),
    );
  }

  private upAxis(m: Model) {
    const next = m.up_axis === "Y" ? "Z" : "Y";
    return h("button", {
      className: "small", title: `If the model lies on its side, switch to ${next} up`,
      onclick: () => this.app.store.apply((p) => edit.setBase(p, m.id, { up_axis: next })),
    }, `${m.up_axis} up`);
  }

  private renderBottom() {
    const { app } = this;
    const draw = app.mode === "draw";
    const offer = app.offer && app.project.canvases.find((c) => c.id === app.offer);
    return [
      h("div", { className: "side left" }, app.link && this.hostChip()),
      h("div", { className: "middle" },
        offer && h("button", { className: "offer card", onclick: () => app.takeOffer() }, `Add to ${offer.name} instead`),
        app.note ? this.noteBar() : app.nudge ? this.nudgeBar() : app.selection.size > 0 && draw && this.selectionBar(),
        h("div", { className: "bar", role: "toolbar", "aria-label": "Tools" },
          h("div", { className: "card" },
            h("button", { className: "mode", "aria-pressed": String(draw), title: "Draw mode (Tab)", onclick: () => app.draw() },
              draw ? "Draw" : app.canvas ? `Draw on ${app.canvas.name}` : "Draw new view"),
            h("button", { className: "mode", "aria-pressed": String(!draw), title: "Camera mode (Tab)", onclick: () => app.lookAround() }, "Camera"),
          ),
          draw ? this.drawTools() : this.cameraTools(),
        ),
      ),
      h("div", { className: "side right" }, draw && this.titleBlock()),
    ];
  }

  private hostChip() {
    const { link } = this.app;
    if (!link) return null;
    return h("button", {
      className: "host card", "aria-pressed": String(link.follow),
      title: link.follow ? "Stop following the host's camera" : "Follow the host's camera again",
      onclick: () => this.app.setFollow(!link.follow),
    }, link.follow ? `Following ${link.source}` : `Follow ${link.source}`);
  }

  private drawTools() {
    const { app } = this;
    const pick = (tool: App["tool"]) => () => {
      app.tool = app.tool === tool ? "pen" : tool;
      if (tool !== "select") app.selection = new Set();
      app.repaint();
      app.refresh();
    };
    const guides = this.button("Perspective guides (G)", ICONS.guides, app.guides, () => this.toggleGuides(), { className: "tool toggle" });
    return [h("div", { className: "card" },
      this.chip("layers", "Layers", h("span", { className: "cut" }, app.activeLayer.name), () => this.layers()),
      this.chip("pen", "Pen", sample(app, 60, 26), () => this.penPanel(), app.tool === "pen" ? "" : "idle"),
      h("div", { className: "holder" },
        this.button("Erase (E)", ICONS.erase, app.tool === "erase", () => {
          pick("erase")();
          this.panel = app.tool === "erase" ? "erase" : null;
        }, { "data-panel": "erase" }),
        this.panel === "erase" && h("div", { className: this.panelClass(), role: "group", "aria-label": "Erase" }, this.erasePanel()),
      ),
      this.button("Select (S)", ICONS.select, app.tool === "select", pick("select")),
      this.button("Note (N)", ICONS.note, app.tool === "note", pick("note")),
      this.button("Straightedge (L, or hold Shift)", ICONS.ruler, app.ruler, () => {
        app.ruler = !app.ruler;
        app.tool = "pen";
        app.refresh();
      }, { className: "tool toggle" }),
      app.guides && app.canvas?.base
        ? h("div", { className: "holder" }, guides, h("div", { className: "panel slim" }, this.guidesPanel()))
        : guides,
      app.hasModels && !app.sheet && this.inkButton()),
      h("div", { className: "card" },
        this.button("Undo (Ctrl+Z)", ICONS.undo, false, app.undo, { disabled: !app.store.canUndo, "aria-pressed": undefined }),
        this.button("Redo (Ctrl+Y)", ICONS.redo, false, app.redo, { disabled: !app.store.canRedo, "aria-pressed": undefined }),
      ),
    ];
  }

  private inkButton() {
    return this.button("Ink in the model (I)", ICONS.inModel, this.app.inkInModel, () => this.app.toggleInk(), { className: "tool toggle" });
  }

  toggleGuides() {
    this.app.guides = !this.app.guides;
    this.app.repaint();
    this.app.refresh();
  }

  private cameraTools() {
    const { app } = this;
    const pair = <T extends string>(now: T, options: [T, string][], set: (v: T) => void) =>
      h("div", { className: "card" }, options.map(([v, label]) =>
        h("button", { className: "mode option", "aria-pressed": String(now === v), onclick: () => set(v) }, label)));
    return [
      app.hasModels && pair(app.project.display, [["arctic", "Arctic"], ["sketch", "Sketch"]], (v) => app.setDisplay(v)),
      app.hasModels && h("div", { className: "card" }, this.inkButton()),
      pair(app.lens, [["perspective", "Perspective"], ["parallel", "Parallel"]], (v) => app.setLens(v)),
      h("div", { className: "card" }, this.chip("look", "Look from", "Look from", () =>
        h("div", { className: "grid around" },
          LOOK.map(([v, label]) => h("button", { className: "cell", style: `grid-area:${v}`, onclick: () => { this.open(null); app.standard(v); } }, label))))),
    ];
  }

  private noteBar() {
    return h("div", { className: "chosen card" },
      // Taking focus would close the note, keeping it, before the click arrived.
      h("button", { className: "plain", onpointerdown: (e: Event) => e.preventDefault(), onclick: () => this.app.removeNote() }, "Delete"));
  }

  private nudgeBar() {
    const { app } = this;
    return h("div", { className: "chosen card", role: "group", "aria-label": "Nearer or farther" },
      app.nudged()?.byHand && h("button", { className: "plain", onclick: () => app.resetNudge() }, "Reset distance"),
      h("button", { className: "plain", onclick: () => app.endNudge() }, "Done"),
    );
  }

  private selectionBar() {
    const { app } = this;
    const others = app.project.layers.filter((l) => l.id !== app.activeLayer.id);
    const c = app.canvas;
    const action = (label: string, change: typeof edit.removeStrokes) =>
      h("button", { className: "plain", onclick: () => app.edit((p, id) => change(p, id, app.selection)) }, label);
    const moving = app.nudgeable;
    return h("div", { className: "chosen card" },
      c && moving && h("button", { className: "plain", onclick: () => app.startNudge(c.id, moving) }, "Nearer or farther"),
      c && edit.canSplit(c, app.selection) && action("Split off", edit.splitDrawing),
      c && edit.canJoin(c, app.selection) && action("Join", edit.joinDrawings),
      others.length > 0 && h("select", {
        "aria-label": "Move the selection to a layer", "data-key": "relayer",
        onchange: (e: Event) => {
          const to = (e.target as HTMLSelectElement).value;
          if (to) app.edit((p, id) => edit.relayerStrokes(p, id, app.selection, to));
        },
      }, h("option", { value: "" }, "Move to layer"), app.project.layers.map((l) => h("option", { value: l.id }, l.name))),
      action("Delete", edit.removeStrokes),
    );
  }

  /* Panels */

  private penPanel() {
    const { app } = this;
    const custom = !app.project.palette.includes(app.pen.color);
    const trial = sample(app, 280, 64);
    trial.classList.add("trial");
    return h("div", { className: "stack pen" },
      trial,
      h("div", { className: "swatches" },
        app.project.palette.map((c, i) =>
          h("button", {
            className: "swatch", style: `--ink:${c}`, title: `Ink ${i + 1}`, "aria-label": `Ink ${c}`,
            "aria-pressed": String(c === app.pen.color), onclick: () => app.setPen({ color: c }),
          })),
        h("label", { className: `swatch any${custom ? " on" : ""}`, style: custom ? `--ink:${app.pen.color}` : "", title: "Any color" },
          h("input", {
            type: "color", value: app.pen.color, "aria-label": "Any color",
            onchange: (e: Event) => app.setPen({ color: (e.target as HTMLInputElement).value }),
          })),
      ),
      h("label", { className: "weight" },
        svg(`<path stroke="none" fill="${app.pen.color}" d="${wedge(232, 18)}"/>`, [232, 18]),
        h("input", {
          type: "range", min: 0, max: 100, step: 1, value: toSlider(app.pen.width), "aria-label": "Lineweight", "data-key": "weight",
          "aria-valuetext": `${app.pen.width} pixels`,
          oninput: (e: Event) => app.setPen({ width: fromSlider(Number((e.target as HTMLInputElement).value)) }),
        }),
        h("output", {}, String(app.pen.width)),
      ),
      h("div", { className: "grid three" },
        LINETYPES.map((line) => {
          const points = [6, 9, 0.5, 0, 58, 9, 0.5, 0];
          const picture = svg(`<path stroke="none" fill="currentColor" d="${pathData(outlines({ points, width: 2, line, straight: true }))}"/>`, [64, 18]);
          return h("button", {
            className: "cell", title: line[0].toUpperCase() + line.slice(1), "aria-label": line, "aria-pressed": String(app.pen.line === line),
            onclick: () => app.setPen({ line }),
          }, picture);
        })),
      h("hr"),
      this.people(),
    );
  }

  /** Who is drawing. Each person has a name and an ink. */
  private people() {
    const { app } = this;
    const known = app.project.authors.some((a) => a.id === app.config.author.id) || !app.config.author.name
      ? app.project.authors
      : [app.config.author, ...app.project.authors];
    return h("div", { className: "people" },
      known.map((a) =>
        h("button", {
          className: "person", style: `--ink:${a.color}`, "aria-pressed": String(a.id === app.author.id && !!app.author.name),
          onclick: () => app.setAuthor(a),
        }, a.name)),
      h("input", {
        type: "text", placeholder: known.length ? "Add someone" : "Your name", "aria-label": "Add someone who is drawing", "data-key": "person",
        onchange: (e: Event) => {
          const field = e.target as HTMLInputElement;
          const name = field.value.trim();
          if (!name) return;
          field.value = "";
          const mine = !app.config.author.name;
          const used = new Set(known.map((a) => a.color));
          const color = known.length ? (app.project.palette.find((c) => !used.has(c)) ?? app.pen.color) : app.pen.color;
          const a = { id: mine ? app.config.author.id : newId("author"), name, color };
          if (mine) app.config.author = a;
          app.keepConfig();
          app.setAuthor(a);
        },
      }),
    );
  }

  private erasePanel() {
    const { app } = this;
    const cell = (label: string, whole: boolean) =>
      h("button", {
        className: "cell", "aria-pressed": String(app.eraseWhole === whole),
        onclick: () => { app.eraseWhole = whole; this.open(null); },
      }, label);
    return h("div", { className: "grid two" }, cell("Part of a line", false), cell("Whole lines", true));
  }

  private guidesPanel() {
    const { app } = this;
    const c = app.canvas!;
    const middle: Vec2 = [(app.window[0] / 2 - app.zoom.x) / app.zoom.scale, (app.window[1] / 3 - app.zoom.y) / app.zoom.scale];
    const set = (guides: Vec2[]) => app.edit((p, id) => edit.setCanvas(p, id, { guides }));
    return h("div", { className: "stack" },
      c.guides.length < 3 && h("button", {
        className: "row", onclick: () => set([...c.guides, [Math.round(middle[0] + c.guides.length * 120 / app.zoom.scale), Math.round(middle[1])]]),
      }, "Add vanishing point"),
      c.guides.length > 0 && h("button", { className: "row", onclick: () => set([]) }, "Clear"),
    );
  }

  private layers() {
    const { app } = this;
    const kinds: [LayerKind, string, string][] = [
      ["topic", "Topic", "Shows together with the others"],
      ["option", "Option", "An alternative: one shows at a time"],
      ["round", "Round", "Everything from one review, dated"],
    ];
    return h("div", { className: "stack layers" },
      [...app.project.layers].reverse().map((l) => this.layerRow(l)),
      h("hr"),
      h("div", { className: "adds" }, "New layer",
        kinds.map(([kind, label, detail]) =>
          h("button", {
            className: "cell", title: detail,
            onclick: () => {
              let made: Layer | null = null;
              app.store.apply((p) => {
                const r = edit.addLayer(p, kind);
                made = r.layer;
                return r.project;
              }, app.attached);
              app.layer = made!.id;
              app.refresh();
              requestAnimationFrame(() => requestAnimationFrame(() => {
                this.root.querySelector<HTMLInputElement>(".layers input[type=text]")?.select();
              }));
            },
          }, label))),
    );
  }

  private layerRow(l: Layer) {
    const { app } = this;
    const active = l.id === app.activeLayer.id;
    const eye = h("button", {
      className: `eye ${l.kind}`, "aria-pressed": String(l.visible), title: l.visible ? `Hide ${l.name}` : `Show ${l.name}`, "aria-label": `Show ${l.name}`,
      onclick: () => app.show((p) => edit.showLayer(p, l.id, !l.visible)),
    }, l.kind !== "option" && svg(ICONS.eye, 18, 20));
    return h("div", { className: `layer${active ? " active" : ""}` },
      eye,
      active
        ? h("input", {
            type: "text", value: l.name, "aria-label": "Layer name", "data-key": `layer-${l.id}`,
            onchange: (e: Event) => {
              const name = (e.target as HTMLInputElement).value.trim();
              if (name) app.store.apply((p) => edit.setLayer(p, l.id, { name }), app.attached);
            },
          })
        : h("button", {
            className: "pick cut",
            onclick: () => {
              app.layer = l.id;
              if (!l.visible) app.show((p) => edit.showLayer(p, l.id, true));
              app.refresh();
            },
          }, l.name),
      app.project.layers.length > 1 && h("button", {
        className: "small", title: `Delete ${l.name} and its ink`, "aria-label": `Delete ${l.name} and its ink`,
        onclick: () => app.store.apply((p) => edit.removeLayer(p, l.id), app.attached),
      }, svg(ICONS.close, 14, 20)),
    );
  }

  /** Name, caption, review status and place in the set, as on a drawing sheet. */
  private titleBlock() {
    const { app } = this;
    const c = app.canvas;
    if (!c) return null;
    const list = app.project.canvases;
    const placed = app.tally();
    const field = (key: "name" | "caption", placeholder: string) =>
      h("input", {
        type: "text", className: key, value: c[key] ?? "", placeholder, "aria-label": placeholder, "data-key": `${key}-${c.id}`,
        onchange: (e: Event) => {
          const v = (e.target as HTMLInputElement).value.trim();
          if (key === "name" && !v) return app.refresh();
          app.edit((p, id) => edit.setCanvas(p, id, { [key]: v || (key === "caption" ? null : c.name) }));
        },
      });
    return h("section", { className: "title card", "aria-label": "This view" },
      field("name", "View name"),
      field("caption", "Add a caption"),
      placed && h("p", {
        className: "placed",
        title: placed.placed < placed.all
          ? "To place the others, start a line on an edge of the model, or draw the same thing from another view."
          : "Markup knows where every drawing of this view is in the model.",
      }, `${placed.placed} of ${placed.all} in the model`),
      !c.base && h("button", {
        className: "small remove", title: "Delete this view", "aria-label": "Delete this view", onclick: () => app.removeCurrent(),
      }, svg(ICONS.close, 14, 20)),
      h("div", { className: "cells" },
        h("div", { className: "status" }, svg(ICONS[c.review.status], 16, 20), h("select", {
          "aria-label": "Review status", "data-key": "status",
          onchange: (e: Event) => {
            const status = (e.target as HTMLSelectElement).value as Status;
            app.edit((p, id) => edit.setCanvas(p, id, { review: { status, by: app.author.name || null, at: new Date().toISOString() } }));
          },
        }, STATUSES.map((s) => h("option", { value: s, selected: s === c.review.status }, STATUS[s])))),
        h("div", { className: "turn" },
          h("button", { title: "Previous view (Page Up)", "aria-label": "Previous view", disabled: list.length < 2, onclick: () => app.step(-1) }, svg(ICONS.previous, 14, 20)),
          h("span", {}, `${list.findIndex((x) => x.id === c.id) + 1} of ${list.length}`),
          h("button", { title: "Next view (Page Down)", "aria-label": "Next view", disabled: list.length < 2, onclick: () => app.step(1) }, svg(ICONS.next, 14, 20)),
        ),
      ),
    );
  }
}

/** Lineweights run from 0.5 to 40 px, with most of the slider given to the fine end. */
const toSlider = (w: number) => Math.round((Math.log(w / 0.5) / Math.log(80)) * 100);
const fromSlider = (v: number) => {
  const w = 0.5 * 80 ** (v / 100);
  return w < 10 ? Math.round(w * 10) / 10 : Math.round(w);
};

/** The slider's track: a wedge from a hairline to a full stroke. */
const wedge = (w: number, height: number) => `M0 ${height / 2 - 0.25}L${w} 0V${height}L0 ${height / 2 + 0.25}Z`;

