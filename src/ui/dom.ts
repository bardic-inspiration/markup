/** The whole UI toolkit: make an element, with attributes, listeners and children. */

type Child = Node | string | null | undefined | false | Child[];
type Attrs = { [key: string]: unknown };

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v as EventListener);
    else if (k in el && k !== "list" && k !== "style") (el as unknown as Attrs)[k] = v;
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  el.append(...flat(children));
  return el;
}

const flat = (c: Child[]): (Node | string)[] =>
  c.flat(Infinity as 1).filter((x): x is Node | string => x !== null && x !== undefined && x !== false) as (Node | string)[];

/** `box` is the drawing's own size: a side, or a width and height. */
export function svg(markup: string, size: number | [number, number] = 20, box: number | [number, number] = size): SVGSVGElement {
  const t = document.createElement("template");
  const [[w, height], [bw, bh]] = [size, box].map((v) => (typeof v === "number" ? [v, v] : v));
  t.innerHTML = `<svg width="${w}" height="${height}" viewBox="0 0 ${bw} ${bh}" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="miter" aria-hidden="true">${markup}</svg>`;
  return t.content.firstChild as SVGSVGElement;
}

/** Drawn on a 20 px grid with one lineweight. */
export const ICONS = {
  erase: '<path d="M7.5 16.5 3 12l8.5-8.5L17 9l-7.5 7.5z M7 8l5.5 5.5 M9.5 16.5H17"/>',
  ruler: '<path d="M4 16 16 4"/><path d="M2.5 14.5l3 3M14.500 2.500l3 3"/>',
  select: '<path stroke-dasharray="2.600 2" d="M10 3.500c4 0 7 2 7 5s-3 5.500-7 5.500-7-2-7-5 3-5.500 7-5.500z"/><path d="M6 13.500c-1.500 1-1.500 3 0 3.500"/>',
  note: '<circle cx="4.500" cy="15.500" r="2" fill="currentColor"/><path d="M8 4.500h6M8 8.500h9.500M8 12.500h9.500"/>',
  guides: '<path d="M1.500 7h17M10 7 2 17M10 7l8 10M10 7v10"/>',
  /** A block, with a line drawn up from it. */
  inModel: '<path d="M2.500 10.500 10 7l7.500 3.500L10 14z M2.500 10.500v3.500L10 17.500l7.500-3.500v-3.500M10 14v3.500"/><path stroke-width="2.200" d="M5.500 9V3.500L13 2"/>',
  undo: '<path d="M7 4 3.500 7.500 7 11M4 7.500h8a4.250 4.250 0 0 1 0 8.500H8"/>',
  redo: '<path d="M13 4l3.500 3.500L13 11M16 7.500H8a4.250 4.250 0 0 0 0 8.500h4"/>',
  eye: '<path d="M1.500 10S4.500 4.750 10 4.750 18.500 10 18.500 10 15.500 15.250 10 15.250 1.500 10 1.500 10z"/><circle cx="10" cy="10" r="2.250" fill="currentColor"/>',
  close: '<path d="M5 5l10 10M15 5 5 15"/>',
  previous: '<path d="M12 4.500 6.500 10l5.500 5.500"/>',
  next: '<path d="M8 4.500 13.500 10 8 15.500"/>',
  /** Review states, in the shapes people tick on paper. */
  open: '<circle cx="10" cy="10" r="6"/>',
  accepted: '<path d="M4 10.500 8.500 15 16.500 5"/>',
  rejected: '<path d="M5 5l10 10M15 5 5 15"/>',
  done: '<circle cx="10" cy="10" r="6" fill="currentColor"/>',
};

/** The app's mark: one stroke of the pen. */
export const MARK = '<path stroke-width="2.600" stroke-linecap="round" stroke-linejoin="round" d="M10.500 21.500c2.200-6.400 5.200-8.800 8-5.200 3.300 4.300 5.600 10.600 8.600 7.400 1.400-1.500 2.400-4.300 3.200-7"/>';
