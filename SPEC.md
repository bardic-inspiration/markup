# Spec

What Markup will do and doesn't yet. Each section describes one piece of design in the present tense, as if built, and names the plan that builds it. The PR that builds a section moves it into [`docs/`](docs/README.md) and deletes it here.

## Sketches in space

*Plan: [#5](https://github.com/bardic-inspiration/markup/issues/5).*

Someone sketches a new volume over three views of a model. Markup shows where those lines land in the model, so the next view can be drawn over them, and hands an agent working in Blender or three.js the ink, a few words about it, and the computed positions.

The evidence is a spike: [its brief](https://github.com/bardic-inspiration/markup/blob/67c2925/spike/sketch-to-space/BRIEF.md), prototype and fixtures at commit `67c2925`. The branch never merges, so a task copies what it needs from there.

**Three rules hold in every section:**

- **Markup finds where ink is. The agent finds what it is.** No drawing turns into a person, a column or any other form.
- **Ink is never shown at a guessed depth.** A drawing that nothing supports is *not placed*, and says so.
- **Integrations stay as they are.** Blender is the only host. There is no new connector, dependency, export format or change to `src-tauri`, and `npm run check` can test every section without Blender, a review tool or a graphics card. `Why:` the owner asked for a lean surface that is easy to test.

A decision marked `Why:` was the agent's call unless it names the owner, and can be reversed.

### Point times after erasing

*Built by [#6](https://github.com/bardic-inspiration/markup/issues/6).*

A stroke's `time` is when its first point was drawn, and each point counts milliseconds from there. Rubbing out part of a stroke leaves pieces that keep both: each piece's `time` moves on by the offset of its own first point.

`restart` in `src/core/edit.ts` zeroes the offsets and leaves `time` alone, so a later piece claims to have been drawn earlier than it was. [Drawings](#format-02) are told apart by these times, and so are the markups in a review PDF.

### Format 0.2

*Built by [#7](https://github.com/bardic-inspiration/markup/issues/7).*

The project gains three things: which strokes were drawn as one thing, notes, and distances set by hand. One version holds all three. `Why:` a version each would mean two more upgrades to write and test.

```ts
export const SCHEMA = "markup/0.2";

interface Stroke {
  // …as it is, and:
  /** The drawing it belongs to: strokes made as one thing. */
  drawing: string;
}

interface Note {
  id: string;
  layer: string;
  author: string;
  /** When it was written, ISO 8601. */
  time: string;
  text: string;
  /** Pin, in canvas pixels. */
  at: Vec2;
  /** Text height in canvas pixels. */
  size: number;
  /** The drawing it is about, or null for a note on the view. */
  drawing: string | null;
}

/** How far away someone put a drawing. */
interface Slide {
  /** The drawing. */
  id: string;
  /** Along the view axis to the middle of the drawing's box, in project units. Null once it is reset. */
  distance: number | null;
  author: string;
  time: string;
}

interface Canvas {
  // …as it is, and:
  notes: Note[];
  slides: Slide[];
}
```

**Drawings.** `src/core/drawings.ts` holds `drawingFor(c: Canvas, s: Stroke): string`, called once when the pen lifts and never revisited. A stroke joins the last drawing on its canvas when it has the same layer and author, starts within 4 seconds of that drawing's last point, and comes within 1.6% of the canvas width or 13% of the extent of the two together, whichever is more. Otherwise it starts a drawing, whose id is the stroke's own id.

- `Why` this rule: on the spike's fixtures it agrees with 30 of 37 choices the prototype and its user made, and the placed volume comes out the same to 0.1 m. The prototype's extra rule for heads and bodies recognizes people, which the app doesn't do. [Splitting and joining](#picking-splitting-and-joining-drawings) cover the rest.
- `Why` the first stroke's id: two copies of an old project get the same drawings when each is opened, so they still merge.

**Notes point at a drawing, not at strokes.** `Why:` erasing gives the pieces of a stroke new ids, and a list of strokes would have to follow every one. The pieces keep their drawing.

**A drawing with no strokes left** is simply not there: a note about it reads as a note on the view, and its slide is ignored. Undo or a merge that brings the ink back brings the tie back.

**On disk**, a canvas file keeps notes beside the strokes of their layer, `layers: [{ layer, strokes, notes }]`, and `slides` on the canvas. In `markup.json`, a view under `markups` gains `notes: [{ id, text, drawing }]`, so an agent reads the words before it opens a canvas. A layer with notes and no ink is listed too, with `bounds: null`.

**Opening 0.1.** `readProject` brings a `markup/0.1` project up to date before it validates: no notes, no slides, and drawings assigned by the rule above in the order the strokes were drawn. Any other version is refused as it is now. Saving writes 0.2, which an older Markup refuses, so people passing a project around need the same version.

**Merging.** Notes merge one by one, as strokes do, and `allIds` includes them, so a deleted note stays deleted. For a slide, the later `time` wins. `Merged` counts notes, and the messages say so in the app and on the command line.

**Edits** (`src/core/edit.ts`):

- Moving a whole drawing moves the pins of its notes. Moving it to another layer takes its notes along.
- Moving part of a drawing to another layer splits that part off, so a drawing is always on one layer.
- Deleting a layer deletes its notes. Deleting or erasing ink keeps the notes. `Why:` words shouldn't vanish because a line did.
- A canvas counts as empty only without strokes *and* notes. Four places ask today, each by itself: `unsaved` and `leaveCanvas` in `src/app.ts`, `dropBlanks` in `src/core/edit.ts` and the start screen in `src/ui/ui.ts`. They share one `isEmpty(c)`.

`schema/markup-0.2.schema.json` takes the place of the 0.1 file. The examples are rebuilt in 0.2.

- **Not changing:** `points`, poses, layers, review status and `removed`. A note has no review status of its own; the view's covers it. `Why:` two places to say "done" would disagree.
- **Makes false:** the format's version and file name in `AGENTS.md` (INV-5), `README.md`, `docs/README.md`, `schema/FORMAT.md` and `tests/check-exports.mjs`.

### Picking, splitting and joining drawings

*Built by [#8](https://github.com/bardic-inspiration/markup/issues/8).*

With Select, a tap picks the whole drawing under it. A second tap on a picked drawing picks the one line. A lasso picks lines, as it does now.

The selection bar offers what fits the selection:

| Button | When | Does |
|---|---|---|
| Split off | The selection is part of one drawing | Gives those strokes a drawing of their own: `splitDrawing(p, canvas, ids)` |
| Join | It touches several drawings on one layer | Makes them one, with the id of the earliest: `joinDrawings(p, canvas, ids)` |

A joined drawing has the notes of all its parts, and the latest slide among them. A split part starts with neither, and gets a new id.

- **Not changing:** the look of the canvas. Drawings show only when picked. `Why:` a list of them, as in the prototype, is one more panel for something people rarely need.

### Notes

*Built by [#9](https://github.com/bardic-inspiration/markup/issues/9).*

A note is a few typed words pinned to the canvas, usually about a drawing. "Volume, roof, plinth" told an agent more than any reading of the shapes did.

- **Making one.** The Note tool (`N`) sits in the bar beside Select. A tap sets the pin and opens a text field there. Enter or a tap elsewhere keeps it, Shift+Enter starts a line, Escape leaves things as they were. An empty note isn't kept.
- **What it is about.** The nearest visible drawing within 2.5% of the canvas width of the pin, and the note goes on that drawing's layer. With none that near, it is about the view and goes on the active layer. While a note is open, its drawing has the selection's dashed box around it.
- **Changing it.** A tap on a note, with Note or Select, opens it. Dragging its pin moves it and ties it to whatever it lands beside. Its bar has Delete.
- **How it looks.** Black Host Grotesk with a white halo, up and to the right of a small black dot, or on the side with room. No card and no color. Lines break at 32 characters, by `noteLines(text)` in `src/core/notes.ts`, which every renderer uses. `Why:` a fixed break needs no text measuring, so a picture, an SVG and the screen agree.
- **Size.** 15 screen pixels when made, stored in canvas pixels as a lineweight is.

One undo step makes, edits, moves or deletes a note. Notes hide with their layer. They work the same on sheets.

- **Not changing:** captions, and handwriting, which stays ink.
- **Makes false:** `docs/design-brief.md` 5.6, "The app doesn't collect the meaning of a sketch." Notes collect it in the author's own words, and the app still doesn't interpret them.

### Notes in pictures

*Built by [#10](https://github.com/bardic-inspiration/markup/issues/10).*

| Output | Notes |
|---|---|
| PNG, saved previews, `images/<view>.png` | Drawn over the ink, as on screen |
| SVG | `<text>` in the group of their layer |
| JSON | [In the data](#format-02), and in the picture above. `<view>.ink.png` stays ink alone. |
| PDF, Review PDF, FDF, DXF | Left out, with a warning |

`Raster.composite(c, strokes, notes)` takes the notes to draw. An export to a format without notes, of views that have some, warns: "Notes aren't in PDF, Review PDF, FDF or DXF. PNG, SVG and JSON have them.", naming only the formats asked for.

`Why` not everywhere: each of those four needs text handling of its own (fonts in PDF, appearance streams in annotations, styles in DXF) and a check in the software that opens it. The owner works in Blender and three.js, which read the JSON.

The library example gets three typed notes, so CI's export of the installed app covers them.

- **Makes false:** nothing. `README.md` "Exports" gains the table's last row.

### The reading order

*Built by [#11](https://github.com/bardic-inspiration/markup/issues/11).*

`schema/FORMAT.md` tells an agent how to model from sketches, in the order that worked:

1. Read the notes, captions and layer names. Then look at every view with its ink.
2. Name the parts, and say which drawings belong to which.
3. For each part, find the edges of the model it starts from. Keep the faces the model already fixes.
4. Fit the remaining sizes to the ink, one view at a time.
5. Compare the views. If they disagree a lot, the reading is probably wrong.
6. Model it plainly, with no detail that wasn't drawn or said.
7. Lay the ink over the result through the same cameras, and look.
8. Report what was added that nobody drew, what was left out, and what is unclear.

It says that notes outrank any guess from the ink, that loose sketches gave a massing within about 2.5 m on a building 36 m long and never dimensions, and that casting ink onto the surface behind it fails for anything that isn't in the model yet. The ray math stays.

A short part, "In Blender and three.js", gives the camera of a view in each:

- **three.js:** `matrixAutoUpdate = false`, `matrixWorldInverse.fromArray(view_matrix)`, `matrixWorld` its inverse, `projectionMatrix.fromArray(projection_matrix)` and its inverse. The world stays Z up. In a Y-up scene, a point (x, y, z) is (x, z, −y).
- **Blender:** the world is the same. `matrix_world` is the inverse of `view_matrix`, which is listed by columns. With `sensor_fit` at `AUTO` and `a = aspect`: `angle = 2·atan(tan(fov_deg/2)·max(1, a))`, or `ortho_scale = height·max(1, a)`; `shift_x = shift[0]·min(1, a)/2`; `shift_y = shift[1]·min(1, 1/a)/2`.

The Blender formulas give back the lens, scale and shift of all six cameras in `tests/fixtures/blender-cameras.json`, so a test can hold them without Blender.

- **Makes false:** in `schema/FORMAT.md`, "To interpret a sketch in 3D, cast its rays into the model". In `README.md`, "Sketches are meant to be read as rays". In `docs/design-brief.md` section 16, what `FORMAT.md` is said to explain.

### Placing lines

*Built by [#12](https://github.com/bardic-inspiration/markup/issues/12).*

Lines of a building can be placed without knowing what they are: they start on edges that already exist, and they run in the building's directions. `src/core/place/` does it, with no DOM and no three.js.

```ts
/** What a canvas sees of the model. The scene supplies it; tests compute it. */
export interface Sight {
  /** Sharp edges of all models: six numbers each, world space. The same array for every canvas. */
  edges: Float32Array;
  /** Distance along the view axis to the model at a canvas pixel. Infinity where there is none. */
  depth(x: number, y: number): number;
}

export interface Place {
  drawing: string;
  canvas: string;
  /** What fixed it: edges of the model, other views, the ground, or a person. */
  how: "edges" | "views" | "ground" | "hand";
  /** 0 to 1. Below 0.3 a drawing isn't placed. */
  support: number;
  /** Every point of every stroke, in the world. */
  strokes: { id: string; points: Vec3[] }[];
  /** The straight lines found, where there are any. */
  lines: { stroke: string; from: Vec3; to: Vec3 }[];
  box: Box3;
}

/** The slow part, for one canvas. Keep it until the canvas's ink or the model changes. */
export function read(p: Project, c: Canvas, sight: Sight): Reading;
/** The quick part: settles all canvases together. Drawings missing from the map aren't placed. */
export function settle(p: Project, readings: Reading[]): Map<string, Place>;
```

The method is the prototype's `wire.js`, described in section 4 of the spike's brief: split into straight runs, give each run a direction, join corners within one drawing, solve the shape, let corners vote for a distance, then let views settle together. Four things differ:

| | Prototype | Here | Why |
|---|---|---|---|
| Directions | World axes | Up, and the strongest right-angled pair of level directions among the model's edges, by length. World axes when that pair holds under a fifth of the level edge length. | With the model turned 30°, world axes read 3 of 6 drawings as lines and placed 5 of 12 pieces. The model's own directions gave the unturned result to the centimeter. The pair holds 67% in the library and 46% in the chair. |
| Lengths in space | Meters | Shares of the model's diagonal: 1.5 m becomes 1/75 of it, 14 m becomes 1/8, and so on from the library's 112 m | At 1:100 the prototype finds none of the library's 1,936 edges, and none in the chair. Shares gave the same result at 1:100, 1:1 and in millimeters. |
| Lengths on the canvas | Pixels | Pixels of a canvas 1600 wide, scaled to the canvas | Canvases are as wide as the window or image they came from. |
| Camera | Its own | `src/core/camera.ts`, which has lens shift | The prototype ignores shift. |

- Drawings support each other across views only if they can be seen together: never two options of one group.
- Only canvases without a sheet take part, and only when the project has a model. A canvas with a parallel camera isn't placed until [parallel views](#parallel-views) are built.
- `tests/fixtures/sketches/` holds the spike's three fixture files as they are. The tests load `examples/library.markup/bases/library.glb` through `src/scene/models.ts`, which works in Node, and work out depth by hand as the spike's `check.mjs` does. The packed `model.json` isn't copied.

Known limits, for `docs/placement.md`: one pair of level directions, so a wing at another angle isn't placed. Curves aren't placed. Little-drawn fragments can be meters off. The thresholds were tuned on one person's sketches of one model.

- **Not changing:** `src/core/guides.ts` keeps to the world axes. `Why:` guides help the hand and must not jump when a model is replaced.
- **Makes false:** `docs/design-brief.md` 14, answer 6, only in part: objects a sketch touches still aren't named, but the model's edges place the ink.

### Standing drawings and hand distances

*Built by [#13](https://github.com/bardic-inspiration/markup/issues/13).*

What the lines can't place:

- **Standing.** A drawing at least 0.62 times as tall as it is wide, whose lowest point meets a level surface, stands there: all its ink on one upright plane that faces the eye. The surface is read from `Sight.depth`, so no height map of the model is needed: level means a normal within 37° of up, within 9 pixels of the point. Where the point is on the face of a low step, it is the level surface up to 44 pixels above or below, at a distance within 15%. On the spike's fixtures this finds the ground for 16 of the 18 upright drawings, within 0.4 m of the prototype. The other two run off the bottom of the canvas and are not placed.
- **Looking down.** When the view axis is within 37° of straight down, the drawing lies on the level surface under its middle instead.
- **Not placed.** Anything else, including a flat oval drawn on the ground in a low view. `Why:` the prototype finds those rings, but by recognizing a round base, and that is left for later.
- **By hand.** A slide with a distance wins over everything. The drawing keeps the shape its lines or its plane gave it, moved along its sight lines until the middle of its box is that far away; it grows as it recedes. One that was not placed gets a plane facing the eye. `support` is 1, and other views may lean on it.

A hand distance belongs to the drawing and is saved with it. Computed places are never saved: they follow from the ink and the model, and would go stale when Blender sends a new version. `Why` a distance and not a factor: a factor would mean something else each time the computed place changes, and nothing at all for a drawing that has none.

### Parallel views

*Built by [#14](https://github.com/bardic-inspiration/markup/issues/14).*

In a parallel view the sight lines never meet, so a drawing's one unknown is how far along them it lies, not its scale. Corners vote for an offset where they vote for a factor in perspective, and moving a drawing by hand doesn't change its size. Everything else is the same, plans and shifted views included.

### Ink in the model

*Built by [#15](https://github.com/bardic-inspiration/markup/issues/15).*

Placed ink shows as lines in the model, in the drawing's colors, thinner behind the model and faint.

- **In draw mode** you see what the *other* views placed, under the canvas you are drawing on. That is how one view guides the next.
- **In camera mode** you see all of it. A film then carries only the ink that isn't placed, so each stroke shows once.
- **A toggle**, "Ink in the model (`I`)", in both modes. It is on by default and not saved in the project.
- **The title block** says how many drawings of this view are placed, as "3 of 4 in the model". Its tooltip says what helps: start a line on an edge of the model, or draw the same thing from another view.

`App.places()` holds the result. It is worked out when the view is still, as the sketch wireframe is, by the same `read` and `settle` everything else calls. Each canvas's reading is kept until its strokes, its pose or the model change; its depth picture isn't kept. `Stage.sight(pose, size): Sight` comes from `survey` and `sharpEnds`. The prototype took 7 to 9 ms per drawing.

- **Not changing:** exported pictures and previews show a view's own ink and nothing from others.
- **Left out:** a second pane beside the canvas, as in the prototype. `Why:` Tab already swaps between the two, and two live 3D views would halve both.

### Moving a drawing nearer or farther

*Built by [#16](https://github.com/bardic-inspiration/markup/issues/16).*

In draw mode, the selection bar has "Nearer or farther" when one whole drawing is picked. In camera mode, tapping placed ink picks its drawing.

Either way the camera swings to the side of it, and the drawing's plane appears: a blue rectangle around the ink, thin sight lines from its corners back to the eye, and a handle. Dragging the plane or the handle slides it along the sight lines, and the ink grows or shrinks with it. It stops lightly at the computed place. A label gives the distance. "Reset distance" sets the slide's `distance` to null.

One drag is one undo step. A drawing that isn't placed starts at the distance of what the model shows behind its middle, or of the view's target where there is nothing.

### Notes in camera mode

*Built by [#17](https://github.com/bardic-inspiration/markup/issues/17).*

A note about a placed drawing shows beside that ink in the model, so words from several views gather around the same part. A note about the view, or about ink that isn't placed, marks the surface under its pin; where there is none, it stays on its film. Notes that would overlap stack. A tap flies to the note's own view.

They show and hide with "Ink in the model".

### Places in the JSON export

*Built by [#18](https://github.com/bardic-inspiration/markup/issues/18).*

Each view in `markup.json` lists its drawings:

```json
"drawings": [{
  "id": "s-4k1x9a",
  "layer": "layer-building",
  "strokes": ["s-4k1x9a", "s-0p2m7c"],
  "notes": ["note-7qd01z"],
  "bounds": [312, 180, 905, 640],
  "computed": {
    "how": "edges",
    "support": 0.82,
    "lines": [{ "stroke": "s-4k1x9a", "from": [-14.5, -5.3, 11.2], "to": [-14.5, 11.5, 11.2] }],
    "plane": null,
    "box": { "min": [-14.6, -5.4, 11.2], "max": [-6.0, 11.6, 17.0] }
  }
}]
```

- `computed` is null for a drawing that isn't placed. `plane` is `{ "point", "normal" }` for one that stands, lies flat or was put there by hand without lines.
- `FORMAT.md` says it is worked out by Markup, where it can be wrong, and that the strokes are the source of truth.
- The exporter gets what it needs through `Raster.sight(c): Promise<Sight | null>` and calls `read` and `settle`, so the dialog, the command line and Blender's connector give the same numbers.
- Every view of the project is read, also those left out of the export, so a drawing's place doesn't depend on what was chosen.
- `tests/check-exports.mjs` checks that the installed app's export of the library has placed drawings.

`Why` lines and not every point: an agent needs the edges, and has the strokes for the rest.

## Open questions

Nothing is built on these.

- **What does the last line in View 11 mean?** In the spike's fixtures it carries the roof's edge 5.6 m on into the hill. Only the person who drew it knows. The tests leave it out.
- **Does placement hold for other hands and models?** The tests cover a turned, a scaled and a shifted library, which are still one person's sketches of one building. New sketches go in `tests/fixtures/sketches/` as they come.

## Not in this version

Settled as "not now", to keep the integrations few and easy to test. The docs already claim no more than is true.

- **Dictation while drawing.** It needs a speech recognizer on the machine, consent for recordings, and first a recorded desk review to show that timing alone ties words to lines. Notes come first, and carry no field for it.
- **The review PDF in Bluebeam Revu.** The docs claim standard PDF annotations, not Revu compatibility.
- **Unity and Unreal.** The [connector protocol](connectors/PROTOCOL.md) says no real host has tested them.
- **Level rings and round bases** in low views, wings at another angle, and curves on a building.
- **Another name.** It stays "Markup".
