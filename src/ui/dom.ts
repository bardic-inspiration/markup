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
  t.innerHTML = `<svg width="${w}" height="${height}" viewBox="0 0 ${bw} ${bh}" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linejoin="miter" aria-hidden="true">${markup}</svg>`;
  return t.content.firstChild as SVGSVGElement;
}

/** Drawn on a 20 px grid with one lineweight. */
export const ICONS = {
  erase: '<path d="M7.5 16.5 3 12l8.5-8.5L17 9l-7.5 7.5z M7 8l5.5 5.5 M9.5 16.5H17"/>',
  ruler: '<path d="M4 16 16 4"/><path d="M2.5 14.5l3 3M14.500 2.500l3 3"/>',
  select: '<path stroke-dasharray="2.600 2" d="M10 3.500c4 0 7 2 7 5s-3 5.500-7 5.500-7-2-7-5 3-5.500 7-5.500z"/><path d="M6 13.500c-1.500 1-1.500 3 0 3.500"/>',
  guides: '<path d="M1.500 7h17M10 7 2 17M10 7l8 10M10 7v10"/>',
  undo: '<path d="M7 4 3.500 7.500 7 11M4 7.500h8a4.250 4.250 0 0 1 0 8.500H8"/>',
  redo: '<path d="M13 4l3.500 3.500L13 11M16 7.500H8a4.250 4.250 0 0 0 0 8.500h4"/>',
  close: '<path d="M5 5l10 10M15 5 5 15"/>',
  previous: '<path d="M12 4.500 6.500 10l5.500 5.500"/>',
  next: '<path d="M8 4.500 13.500 10 8 15.500"/>',
};
