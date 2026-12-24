/** Holds the project and its history. Snapshots share structure, so each step is cheap. */

import { stamp } from "./changes.ts";
import { now, type Project } from "./model.ts";

interface Step {
  project: Project;
  /** Canvas the change happened on, so undo can show what it undid. */
  canvas: string | null;
  /** For a merge: the last known version on the side of it that this step leads to, and on the other. */
  known?: { to: Project; from: Project };
}

const DEPTH = 500;

export class Store {
  private past: Step[] = [];
  private future: Step[] = [];
  private listeners = new Set<() => void>();
  private held: Project | null = null;
  /**
   * The project as last opened, saved, sent or merged. Other copies may hold anything in it, so what
   * differs from it was changed or deleted here.
   */
  private known: Project;
  project: Project;

  constructor(project: Project) {
    this.project = project;
    this.known = project;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const fn of this.listeners) fn();
  }

  /** Apply a change. View state such as layer visibility passes `history: false`. */
  apply(change: (p: Project) => Project, canvas: string | null = null, history = true): void {
    const next = change(this.project);
    if (next === this.project) return;
    if (history && !this.held) {
      this.past.push({ project: this.project, canvas });
      if (this.past.length > DEPTH) this.past.shift();
      this.future = [];
    }
    this.project = next;
    this.emit();
  }

  /** Everything until `release` becomes one step: an erasing drag, a move. */
  hold(): void {
    this.held ??= this.project;
  }

  release(canvas: string | null): void {
    const before = this.held;
    this.held = null;
    if (!before || before === this.project) return;
    this.past.push({ project: before, canvas });
    this.future = [];
    this.emit();
  }

  private step(from: Step[], to: Step[]): string | null | undefined {
    const s = from.pop();
    if (!s || this.held) return undefined;
    const { known } = s;
    to.push({ project: this.project, canvas: s.canvas, known: known && { to: known.from, from: known.to } });
    // Undoing a merge deletes nothing, unless the result was saved or sent since.
    if (known && this.known === known.from) this.known = known.to;
    // Visibility is how you're looking, not what you drew, so undo leaves it be.
    const visible = new Map(this.project.layers.map((l) => [l.id, l.visible]));
    this.project = {
      ...s.project,
      display: this.project.display,
      layers: s.project.layers.map((l) => ({ ...l, visible: visible.get(l.id) ?? l.visible })),
    };
    this.emit();
    return s.canvas;
  }

  /** Returns the canvas the undone change was on, or undefined if there was nothing to undo. */
  undo = () => this.step(this.past, this.future);
  redo = () => this.step(this.future, this.past);

  get canUndo() {
    return this.past.length > 0;
  }
  get canRedo() {
    return this.future.length > 0;
  }

  /** The project as another copy may see it: with when things were changed, and what was deleted. */
  stamped = (at = now()): Project => stamp(this.project, this.known, at);

  /** `out`, which `stamped` made from `from`, was saved or sent. */
  wentOut(out: Project, from: Project): void {
    this.known = out;
    // The pieces of a stroke that is rubbed out later take its time from here.
    this.apply((p) => (p === from && p.canvases !== out.canvases ? { ...p, canvases: out.canvases } : p), null, false);
  }

  /** Takes the result of merging a copy into `stamped`, as one step. */
  merged(project: Project, canvas: string | null): void {
    const from = this.known;
    this.apply(() => project, canvas);
    this.known = project;
    const step = this.held ? undefined : this.past.at(-1);
    if (step) step.known = { to: from, from: project };
  }

  /** Start over with another project. */
  reset(project: Project): void {
    this.project = project;
    this.known = project;
    this.past = [];
    this.future = [];
    this.held = null;
    this.emit();
  }
}
