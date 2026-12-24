import { expect, it } from "vitest";
import { addStroke, removeCanvas, setCanvas, setLayer, showLayer } from "../src/core/edit.ts";
import { type Canvas, newLayer, type Project } from "../src/core/model.ts";
import { read, settle } from "../src/core/place/index.ts";
import { placedInk, Places, tally } from "../src/core/place/keep.ts";
import { stroke } from "./helpers.ts";
import { LAYER, over, sightOf, sketched } from "./sketches.ts";

const EXTENSION = ["View 11", "View 12", "View 13"];
const extension = over(EXTENSION.map(sketched));

/** Places that note which canvases they read. `work` does all that is due, and says what that was. */
function counted() {
  const seen: string[] = [];
  const places = new Places((c: Canvas) => {
    seen.push(c.name);
    return sightOf(c.name);
  });
  const work = (p: Project, model = 1) => {
    seen.length = 0;
    const before = places.found;
    let steps = 0;
    while (places.step(p, model)) steps++;
    return { read: [...seen], settled: places.found !== before, steps };
  };
  return { places, work };
}

it("reads each canvas once, one at a time, then settles as everything else does", () => {
  const { places, work } = counted();
  expect(work(extension)).toEqual({ read: EXTENSION, settled: true, steps: 4 });
  expect(places.found).toEqual(settle(extension, extension.canvases.map((c) => read(extension, c, sightOf(c.name)))));
  expect(work(extension)).toEqual({ read: [], settled: false, steps: 0 });
});

it("reads only the canvas with a new stroke again, then settles", () => {
  const { work } = counted();
  work(extension);
  const drawn = addStroke(extension, "View 12", stroke(LAYER, [[100, 100], [160, 100]]));
  expect(work(drawn)).toEqual({ read: ["View 12"], settled: true, steps: 2 });
});

it("reads nothing again for what doesn't move ink", () => {
  const { places, work } = counted();
  work(extension);
  expect(work(showLayer(extension, LAYER, false)).steps).toBe(0);
  expect(work(setCanvas(extension, "View 11", { name: "South" })).steps).toBe(0);
  const slides = [{ id: extension.canvases[0].strokes[0].drawing, distance: 30, author: "", time: "2026-12-24T10:00:00Z" }];
  const slid = { ...extension, canvases: extension.canvases.map((c, i) => (i ? c : { ...c, slides })) };
  expect(work(slid)).toEqual({ read: [], settled: true, steps: 1 });
  expect(places.found.get(slides[0].id)!.how).toBe("hand");
  expect(work(removeCanvas(slid, "View 11"))).toEqual({ read: [], settled: true, steps: 1 });
  expect([...places.found.values()].some((x) => x.canvas === "View 11")).toBe(false);
});

it("reads everything again when the model changes", () => {
  const { work } = counted();
  work(extension);
  expect(work(extension, 2)).toEqual({ read: EXTENSION, settled: true, steps: 4 });
});

it("reads only the canvas whose pose changed again", () => {
  const { work } = counted();
  work(extension);
  const turned = setCanvas(extension, "View 12", (c) => ({ ...c, pose: { ...c.pose, position: [...c.pose.position] } }));
  expect(work(turned)).toEqual({ read: ["View 12"], settled: true, steps: 2 });
});

it("settles again, without reading, when an option changes its group", () => {
  const { places, work } = counted();
  // A fragment in View 13 that only the other two views place, on an option of its own.
  const fragment = "om179808957597316";
  const [a, b] = [newLayer("A", "option", "roof"), newLayer("B", "option", "roof")];
  const canvases = extension.canvases.map((c) => ({ ...c, strokes: c.strokes.map((s) => ({ ...s, layer: c.name === "View 13" ? b.id : a.id })) }));
  const p: Project = { ...extension, layers: [a, b], canvases };
  work(p);
  expect(places.found.has(fragment)).toBe(false);
  expect(work(setLayer(p, b.id, { group: "yard" }))).toEqual({ read: [], settled: true, steps: 1 });
  expect(places.found.get(fragment)?.how).toBe("views");
});

it("shows what other canvases placed, on layers that show", () => {
  const { places, work } = counted();
  const [a, b] = [newLayer("A", "option", "roof"), newLayer("B", "option", "roof")];
  const layers = [{ ...a, visible: true }, { ...b, visible: false }];
  const p: Project = {
    ...extension,
    layers,
    canvases: extension.canvases.map((c) => ({ ...c, strokes: c.strokes.map((s) => ({ ...s, layer: c.name === "View 13" ? b.id : a.id })) })),
  };
  work(p);
  const ids = (names: string[]) => p.canvases.filter((c) => names.includes(c.name)).flatMap((c) => c.strokes.filter((s) => places.found.has(s.drawing)).map((s) => s.id)).sort();
  const shown = (q: Project, except: string | null) => placedInk(q, places.found, except).map((s) => s.id).sort();
  expect(shown(p, null)).toEqual(ids(["View 11", "View 12"]));
  expect(shown(p, "View 11")).toEqual(ids(["View 12"]));
  expect(shown(showLayer(p, b.id, true), null)).toEqual(ids(["View 13"]));
  expect(tally(p, places.found, p.canvases[2])).toEqual({ placed: 0, all: 0 });
});

it("counts the drawings of a view that are placed", () => {
  const { places, work } = counted();
  // Nothing is near this line, so nothing places it.
  const p = addStroke(extension, "View 13", stroke(LAYER, [[60, 40], [90, 45], [60, 50], [90, 55]], { id: "stray" }));
  work(p);
  const c = p.canvases[2];
  const all = new Set(c.strokes.map((s) => s.drawing)).size;
  expect(tally(p, places.found, c)).toEqual({ placed: all - 1, all });
  expect(placedInk(p, places.found, null).some((s) => s.id === "stray")).toBe(false);
});
