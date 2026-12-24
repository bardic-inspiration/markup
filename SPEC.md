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

### Standing drawings and hand distances

*Built by [#13](https://github.com/bardic-inspiration/markup/issues/13).*

What [the lines](docs/placement.md) can't place. `Place.how` gains `"ground"` for a drawing that stands or lies on the model, and `"hand"` for one with a distance.

- **Standing.** A drawing at least 0.62 times as tall as it is wide, whose lowest point meets a level surface, stands there: all its ink on one upright plane that faces the eye. The surface is read from `Sight.depth`, so no height map of the model is needed: level means a normal within 37° of up, within 9 pixels of the point. Where the point is on the face of a low step, it is the level surface up to 44 pixels above or below, at a distance within 15%. On the spike's fixtures this finds the ground for 16 of the 18 upright drawings, within 0.4 m of the prototype. The other two run off the bottom of the canvas and are not placed.
- **Looking down.** When the view axis is within 37° of straight down, the drawing lies on the level surface under its middle instead.
- **Not placed.** Anything else, including a flat oval drawn on the ground in a low view. `Why:` the prototype finds those rings, but by recognizing a round base, and that is left for later.
- **By hand.** A slide with a distance wins over everything. The drawing keeps the shape its lines or its plane gave it, moved along its sight lines until the middle of its box is that far away; it grows as it recedes. One that was not placed gets a plane facing the eye. `support` is 1, and other views may lean on it.

A hand distance belongs to the drawing and is saved with it. Computed places are never saved: they follow from the ink and the model, and would go stale when Blender sends a new version. `Why` a distance and not a factor: a factor would mean something else each time the computed place changes, and nothing at all for a drawing that has none.

### Parallel views

*Built by [#14](https://github.com/bardic-inspiration/markup/issues/14).*

A canvas with a parallel camera takes part in [placement](docs/placement.md) too. Its sight lines never meet, so a drawing's one unknown is how far along them it lies, not its scale. Corners vote for an offset where they vote for a factor in perspective, and moving a drawing by hand doesn't change its size. Everything else is the same, plans and shifted views included.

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
