# Where a drawing is in the model

Markup works out where a drawing is in the model, without knowing what it shows. For straight lines, two facts do it: people start a line on an edge that is already there, and the lines of a building run in the directions the building runs in. Other drawings stand or lie on what is under them, and a distance set by hand beats both. The code is in `src/core/place/`. It uses no DOM and no three.js.

A drawing that nothing supports is *not placed*. It is missing from the result, not put at a guessed depth. The exception is a drawing that can [stand or lie](#standing-and-lying-drawings) on a level surface behind it. It is put there even if it was meant to be in the air, nearer by, and so are lines that found no other support. Its `how` is `ground`, and its support is the least there is.

## Using it

- `read(project, canvas, sight)` is the slow part, for one canvas. Keep its result until the canvas's ink or pose, or the model, changes.
- `settle(project, readings)` settles all canvases together and returns a `Place` for each placed drawing. It changes no reading.
- `Sight` is what a canvas sees of the model: the sharp edges of all models, and the depth at a pixel. Pass the same array of edges for every canvas, since what is worked out from it is kept with it.

A `Place` holds every point of every stroke in the world, the straight lines found, a box, its support from 0 to 1, and what fixed it:

| `how` | What fixed it |
|---|---|
| `edges` | Lines that start on edges of the model |
| `views` | Lines that agree with those placed from other views |
| `ground` | The level surface it stands or lies on |
| `hand` | The distance in its slide |

A drawing with `plane` has all its ink on that plane, and no lines. Places follow from the ink and the model, so they are never saved.

`Places` in `src/core/place/keep.ts` does the keeping. Each `step` reads one canvas whose strokes, pose or model changed, or settles once all are read. Notes, names and layer visibility cause no work.

On the library's 1,936 usable edges, a canvas takes 10 to 40 ms to read and three canvases take a few milliseconds to settle.

## In the app

`App.places()` holds the result, for the ink shown in the model and the count in the title block. The [JSON export](../schema/FORMAT.md#computed-places) calls `read` and `settle` itself, with the `Sight` its `Raster` supplies, so it needs no window and gives the same numbers. The work starts when the view is still, goes a canvas at a time, and waits while the pen is down. Until it is done, the last result shows. `Stage.sight` supplies the edges, and draws the depth picture only when `read` first asks for a depth; the picture isn't kept.

Every canvas is read and settled, whatever its layers show, so hiding a layer never moves another drawing. What shows is chosen afterwards. How it looks is in the [design brief](design-brief.md#ink-in-the-model).

## How lines are placed

1. **Directions.** Up, and the strongest right-angled pair of level directions among the model's edges, by length. The pair has to hold a fifth of the level edge length, or the world axes serve. It holds two thirds in the library example and about half in the chair.
2. **Straight or not.** A drawing takes part when at least 70% of it runs in those directions as seen at that spot, and it doesn't turn gently all the way round. One thin line always takes part.
3. **Runs and corners.** Each stroke is split into straight runs, each with a direction. Ends that meet within one drawing become a corner. Lines that meet form a piece. Separate drawings are never joined.
4. **Shape.** The corners get the relative depths at which every run follows its direction best. One unknown is left per piece: its distance.
5. **Distance.** Every corner within 16 pixels of an edge that shows votes for one. Loose ends count most. They are then pinned to the edges they touch, and the shape is solved again.
6. **Other views.** Lines placed from other views are edges to start on as well, and agreement with them helps to choose between distances. Weak agreement is ignored, since it pulls good answers off.
7. **Support.** It starts at the model's edges and spreads from view to view, so two drawings can't hold each other up. A drawing's support is that of its pieces, by drawn length, and 0.3 is the least that places it.

A stroke's points take the depth of its own lines. Ink of a placed drawing that isn't part of a placed line takes the depth of the nearest one.

Lengths in space are shares of the diagonal of the model's box, measured along its own directions, so units and turns don't matter. Lengths on the canvas are pixels of a canvas 1600 wide.

## Standing and lying drawings

What the lines don't place, the surface under it can. `read` finds it from `Sight.depth`, so it needs no height map of the model. A surface is level when it tilts 37° or less from flat as seen from above, and it is looked for within 9 pixels of a point.

- **Standing.** A drawing at least 0.62 times as tall as it is wide, whose lowest point is on the canvas and meets a level surface, stands there: all its ink on one upright plane that faces the eye. Where that point is on the face of a low step, the surface is the one up to 44 pixels above or below, at a distance within 15%.
- **Lying.** When the view axis is within 37° of straight down, a drawing of any shape lies flat on the level surface under the middle of its box instead.
- **Not placed.** Anything else, such as a flat oval drawn on the ground in a low view, or a drawing that runs off the bottom of the canvas. One thin line isn't either: it shows nothing of what it would stand on, so only edges and other views place it.

Such a place has a support of 0.3, the least there is, and no lines, so no other view leans on it.

## Distances set by hand

A slide with a distance wins over everything. The drawing keeps the shape its lines or its plane gave it, and moves along its sight lines until the middle of its box is that far along the view axis, growing as it recedes. In a parallel view it keeps its size, and the distance can be zero or negative, since such a view also shows what is beside and behind its eye. A reset slide, with a null distance, changes nothing.

A slide stores a distance, not a factor on the computed place. A factor would mean another place each time the computed one changes, and nothing for a drawing that has none.

- Lines that nothing has placed still have a shape, and are taken to be all at one distance before moving.
- A drawing with no shape gets a plane square to the view.
- Its support is 1, and other views lean on its lines.
- The distance is to the middle of the box, so erasing part of the drawing moves what is left: the box is another one, and its middle goes to the same distance.

The app writes one with [Nearer or farther](design-brief.md#ink-in-the-model). `src/core/place/slide.ts` turns a pointer position into a distance, and `Places.tried` settles with a distance that isn't saved, for the drag. A drawing that isn't placed starts at the distance of what the model shows behind its middle, or else of its view's target.

A distance does nothing in a view where nothing is placed (see below).

The perspective guides (`src/core/guides.ts`) keep to the world axes. They help the hand, and must not jump when a model is replaced.

## Parallel views

Sight lines that run side by side leave a piece one unknown as well: how far along them it lies, instead of how large it is. Everything above holds, with these differences:

- **Distances differ by a length, not by a factor.** What is a share of the distance in perspective, such as how far apart two votes may be and still agree, is the same share of the model's diagonal. So where the eye sits along the view axis doesn't matter.
- **A direction within 6° of the view axis is left out.** A plan sees the building's uprights end-on, so they fix no depth.
- **Of edges in one direction seen within 2 pixels of each other, only the nearest counts.** In a plan, the foot of a wall lies right behind its top.
- **A standing drawing** faces against the view axis, as there is no one eye to face.

## What takes part

- Canvases without a sheet, in perspective or parallel, lens shift included, in a project whose model has sharp edges.
- Drawings on two options of one group never support each other, because they are never seen together. A drawing outside the group can rest on one option and support the other.

## Limits

- There is one pair of level directions, so a wing at another angle isn't placed.
- Curves are placed only as standing or lying drawings, on one flat plane.
- Fragments with little drawn can be meters off.
- Any single thin line is read as a building's line, so a stray stroke that ends on an edge is placed there. One that touches no edge and agrees with no other view isn't placed.
- A drawing made in the air whose lowest point has a level surface behind it stands on that surface, however far off.
- The model's size sets how near counts as near. A small building in a very large site has fewer edges that count.
- An edge that runs past the eye, partly behind it, doesn't count in a perspective view.
- Lines that firmly touch the model's edges in their own view stay there, even when another view shows them elsewhere. Ink in the air can touch an edge behind it by chance.
- The thresholds were tuned on one person's sketches of one model, those in `tests/fixtures/sketches/`. All of these are in perspective: parallel views are tested only with lines computed from the model.
