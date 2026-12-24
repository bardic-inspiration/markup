/**
 * Pointers, wheel and keys. Every pointer is treated alike: one draws or turns, two move
 * the view, a side button erases. What a stroke means is decided in tools.ts.
 */

import type { App } from "../app.ts";
import { dolly, look, orbit, pan, walk, distance } from "../core/camera.ts";
import type { Vec2 } from "../core/model.ts";
import { type Press, press, type Sample, TAP } from "./tools.ts";
import { shownNoteAt } from "./notes.ts";
import { onPlane } from "./nudge.ts";
import type { View } from "./view.ts";

interface Down {
  id: number;
  at: Vec2;
  start: Vec2;
  time: number;
}

/** A second contact this soon after the first means "move the view", not "draw". */
const PAIR_MS = 220;
const HOLD_MS = 450;

export class Input {
  private downs = new Map<number, Down>();
  private press: Press | null = null;
  private what: "tool" | "turn" | "slide" | "pair" | "nudge" | null = null;
  private real = false;
  private held = new Set<string>();
  private walking = 0;
  private holdTimer = 0;
  private space = false;

  private app: App;
  private view: View;
  private el: HTMLElement;

  constructor(app: App, view: View, el: HTMLElement) {
    this.app = app;
    this.view = view;
    this.el = el;
    el.addEventListener("pointerdown", this.down);
    el.addEventListener("pointermove", this.move);
    el.addEventListener("pointerup", this.up);
    el.addEventListener("pointercancel", this.cancel);
    el.addEventListener("pointerleave", () => this.setCursor(null));
    el.addEventListener("wheel", this.wheel, { passive: false });
    el.addEventListener("contextmenu", (e) => e.preventDefault());
    addEventListener("keydown", (e) => {
      if (e.code === "Space" && !typing(e)) this.space = true;
      if (!typing(e) && !e.ctrlKey && !e.metaKey && !e.altKey) this.startWalk(e.code);
    });
    addEventListener("keyup", (e) => {
      if (e.code === "Space") this.space = false;
      this.held.delete(e.code);
    });
    addEventListener("blur", () => this.held.clear());
  }

  private sample = (e: PointerEvent): Sample => {
    const { zoom } = this.app;
    // Devices without pressure report exactly 0, 0.5 or 1. Once it varies, it is real.
    if (![0, 0.5, 1].includes(e.pressure)) this.real = true;
    return {
      x: (e.clientX - zoom.x) / zoom.scale,
      y: (e.clientY - zoom.y) / zoom.scale,
      pressure: this.real ? e.pressure : null,
      time: e.timeStamp,
    };
  };

  private setCursor(at: Vec2 | null) {
    this.view.cursor = at;
    if (this.app.mode === "draw" && (this.app.tool === "erase" || this.app.guides)) this.view.request(false);
  }

  private down = (e: PointerEvent) => {
    // A press that closes a note does nothing else. Moving the view leaves the note open.
    const writing = this.app.note !== null;
    const middle = e.button === 1 || this.space;
    if (!(writing && middle)) (document.activeElement as HTMLElement | null)?.blur();
    this.el.setPointerCapture(e.pointerId);
    // Keeps the browser from taking focus off an open note.
    if (this.app.note) e.preventDefault();
    const at: Vec2 = [e.clientX, e.clientY];
    const first = [...this.downs.values()][0];
    this.downs.set(e.pointerId, { id: e.pointerId, at, start: at, time: e.timeStamp });
    clearTimeout(this.holdTimer);

    if (this.downs.size === 2 && first) {
      // Drawing already under way wins over a stray second contact.
      if (this.what === "tool" && e.timeStamp - first.time > PAIR_MS) return;
      this.press?.cancel();
      this.setPress(null);
      this.app.dropNudge(false);
      this.what = "pair";
      return;
    }
    if (this.downs.size > 1) return;

    this.real = false;
    if (this.app.mode === "draw") {
      if (middle) this.what = "slide";
      else if (writing) {
        this.app.closeNote();
        this.what = null;
      } else {
        this.what = "tool";
        const side = e.button === 2 || e.button === 5;
        this.setPress(press(this.app, this.sample(e), { erase: side, ruler: e.shiftKey }));
      }
      return;
    }
    this.what = middle || e.button === 2 || e.shiftKey ? "slide" : "turn";
    if (this.what === "turn" && onPlane(this.app, at)) {
      this.what = "nudge";
      return;
    }
    // Holding still over a frame shows what is on it.
    this.holdTimer = window.setTimeout(() => {
      this.app.hover = this.app.frameAt(...at);
      this.app.repaint();
    }, HOLD_MS);
  };

  private setPress(p: Press | null) {
    this.press = this.view.press = p;
    this.app.pressing = p !== null;
    this.view.request(false);
  }

  private move = (e: PointerEvent) => {
    const d = this.downs.get(e.pointerId);
    const at: Vec2 = [e.clientX, e.clientY];
    if (!d) {
      this.setCursor(at);
      if (this.app.mode === "camera" && !this.downs.size) this.hover(at);
      return;
    }
    const before = this.middle();
    const [dx, dy] = [at[0] - d.at[0], at[1] - d.at[1]];
    d.at = at;
    if (e.pointerId === [...this.downs.keys()][0]) this.view.cursor = at;

    if (this.what === "tool") {
      if (e.pointerId !== [...this.downs.keys()][0]) return;
      const all = e.getCoalescedEvents?.() ?? [];
      this.press?.move((all.length ? all : [e]).map(this.sample));
      this.view.request(false);
      return;
    }
    if (this.what === "pair") {
      const after = this.middle();
      if (before && after && before.span > 0) {
        this.shift(before.span / Math.max(1, after.span), after.at, after.at[0] - before.at[0], after.at[1] - before.at[1]);
      }
      return;
    }
    if (this.what === "nudge") {
      if (e.pointerId !== [...this.downs.keys()][0]) return;
      if (this.app.nudge?.drag || Math.hypot(at[0] - d.start[0], at[1] - d.start[1]) >= TAP) this.app.dragNudge(d.start, at);
      return;
    }
    if (this.what === "turn") {
      if (Math.hypot(at[0] - d.start[0], at[1] - d.start[1]) < TAP && !this.turning) return;
      if (!this.turning) {
        clearTimeout(this.holdTimer);
        this.app.hover = null;
        this.app.steer((p) => p);
        this.app.pivot();
        this.turning = true;
      }
      const k = Math.PI / this.app.window[1];
      this.app.steer((p) => (e.altKey ? look : orbit)(p, dx * k, dy * k));
    } else if (this.what === "slide") this.shift(1, at, dx, dy);
  };
  private turning = false;

  /** Center and spread of the first two contacts. */
  private middle() {
    const [a, b] = [...this.downs.values()];
    return b
      ? {
          at: [(a.at[0] + b.at[0]) / 2, (a.at[1] + b.at[1]) / 2] as Vec2,
          span: Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]),
        }
      : null;
  }

  /** Move the view: `factor` below 1 comes closer. */
  private shift(factor: number, at: Vec2, dx: number, dy: number) {
    const { app } = this;
    if (app.mode === "draw") {
      app.zoomBy(1 / factor, at, dx, dy);
      return;
    }
    const [w, h] = app.window;
    const ndc: Vec2 = [(2 * at[0]) / w - 1, 1 - (2 * at[1]) / h];
    app.steer((p) => {
      const q = pan(p, dx / h, dy / h);
      return factor === 1 ? q : dolly(q, factor, ndc);
    });
  }

  private hover(at: Vec2) {
    const plane = onPlane(this.app, at);
    const note = !plane && shownNoteAt(this.app.modelNotes(), at) !== null;
    // Over a note, the frame behind it stays as it is: a tap there goes to the note's view.
    const id = plane || note ? null : this.app.frameAt(...at);
    this.el.style.cursor = plane ? "grab" : note || id ? "pointer" : "";
    if (id === this.app.hover) return;
    this.app.hover = id;
    this.app.repaint();
  }

  private up = (e: PointerEvent) => {
    const d = this.downs.get(e.pointerId);
    if (!d) return;
    const first = e.pointerId === [...this.downs.keys()][0];
    this.downs.delete(e.pointerId);
    clearTimeout(this.holdTimer);
    if (this.what === "tool" && first) {
      this.press?.up();
      this.setPress(null);
    }
    if (this.what === "nudge" && first) this.app.dropNudge();
    const still = Math.hypot(e.clientX - d.start[0], e.clientY - d.start[1]) < TAP;
    if (this.what === "turn" && !this.turning && still && e.timeStamp - d.time < HOLD_MS) this.app.tap(d.at);
    if (!this.downs.size || first) {
      this.what = this.downs.size ? this.what : null;
      this.turning = false;
    }
  };

  private cancel = (e: PointerEvent) => {
    this.downs.delete(e.pointerId);
    this.press?.cancel();
    this.setPress(null);
    this.app.dropNudge(false);
    clearTimeout(this.holdTimer);
    this.turning = false;
    if (!this.downs.size) this.what = null;
  };

  private wheel = (e: WheelEvent) => {
    e.preventDefault();
    if (this.press) return;
    const lines = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 400 : 1;
    const amount = e.deltaY * lines * (e.ctrlKey ? 0.01 : 0.0015);
    this.shift(Math.exp(Math.max(-0.6, Math.min(0.6, amount))), [e.clientX, e.clientY], 0, 0);
  };

  /* Walking: W A S D, with Q and E for down and up. */

  private static readonly WALK: Record<string, [number, number, number]> = {
    KeyW: [0, 1, 0], KeyS: [0, -1, 0], KeyA: [-1, 0, 0], KeyD: [1, 0, 0], KeyQ: [0, 0, -1], KeyE: [0, 0, 1],
  };

  private startWalk(code: string) {
    if (this.app.mode !== "camera" || !Input.WALK[code]) return;
    this.held.add(code);
    if (this.walking) return;
    // Pace fits the size of what you are looking at.
    const pace = Math.max(1e-3, distance(this.app.camera)) * 0.7;
    let last = performance.now();
    const step = (t: number) => {
      if (!this.held.size || this.app.mode !== "camera") {
        this.walking = 0;
        return;
      }
      const k = (Math.min(60, t - last) / 1000) * pace;
      last = t;
      const v = [...this.held].map((c) => Input.WALK[c]).reduce((a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]);
      this.app.steer((p) => walk(p, v[0] * k, v[1] * k, v[2] * k));
      this.walking = requestAnimationFrame(step);
    };
    this.walking = requestAnimationFrame(step);
  }
}

export const typing = (e: Event) =>
  e.target instanceof HTMLElement && (e.target.matches("input:not([type=range]), textarea, select") || e.target.isContentEditable);
