# Where a drawing is in the model

Markup works out where the straight lines of a drawing lie in the model, without knowing what they are. Two facts do it: people start a line on an edge that is already there, and the lines of a building run in the directions the building runs in. The code is in `src/core/place/`. It uses no DOM and no three.js, and nothing in the app calls it yet.

A drawing that nothing supports is *not placed*. It is missing from the result, never put at a guessed depth.

## Using it

- `read(project, canvas, sight)` is the slow part, for one canvas. Keep its result until the canvas's ink or the model changes.
- `settle(project, readings)` settles all canvases together and returns a `Place` for each placed drawing. It changes no reading.
- `Sight` is what a canvas sees of the model: the sharp edges of all models, and the depth at a pixel. Pass the same array of edges for every canvas, since what is worked out from it is kept with it.

A `Place` holds every point of every stroke in the world, the straight lines found, a box, what fixed it (`edges` of the model or other `views`), and its support from 0 to 1. Places follow from the ink and the model, so they are never saved.

On the library's 1,936 usable edges, a canvas takes 10 to 40 ms to read and three canvases take a few milliseconds to settle.

## How it works

1. **Directions.** Up, and the strongest right-angled pair of level directions among the model's edges, by length. The pair has to hold a fifth of the level edge length, or the world axes serve. It holds two thirds in the library example and about half in the chair.
2. **Straight or not.** A drawing takes part when at least 70% of it runs in those directions as seen at that spot, and it doesn't turn gently all the way round. One thin line always takes part.
3. **Runs and corners.** Each stroke is split into straight runs, each with a direction. Ends that meet within one drawing become a corner. Lines that meet form a piece. Separate drawings are never joined.
4. **Shape.** The corners get the relative depths at which every run follows its direction best. One unknown is left per piece: its distance.
5. **Distance.** Every corner within 16 pixels of an edge that shows votes for one. Loose ends count most. They are then pinned to the edges they touch, and the shape is solved again.
6. **Other views.** Lines placed from other views are edges to start on as well, and agreement with them helps to choose between distances. Weak agreement is ignored, since it pulls good answers off.
7. **Support.** It starts at the model's edges and spreads from view to view, so two drawings can't hold each other up. A drawing's support is that of its pieces, by drawn length, and 0.3 is the least that places it.

A stroke's points take the depth of its own lines. Ink of a placed drawing that isn't part of a placed line takes the depth of the nearest one.

Lengths in space are shares of the diagonal of the model's box, measured along its own directions, so units and turns don't matter. Lengths on the canvas are pixels of a canvas 1600 wide.

The perspective guides (`src/core/guides.ts`) keep to the world axes. They help the hand, and must not jump when a model is replaced.

## What takes part

- Perspective canvases without a sheet, lens shift included, in a project that has a model. Drawings in parallel views aren't placed.
- Drawings on two options of one group never support each other, because they are never seen together. A drawing outside the group can rest on one option and support the other.

## Limits

- There is one pair of level directions, so a wing at another angle isn't placed.
- Curves aren't placed.
- Fragments with little drawn can be meters off.
- Any single thin line is read as a building's line, so a stray stroke that ends on an edge is placed there.
- The model's size sets how near counts as near. A small building in a very large site has fewer edges that count.
- An edge that runs past the eye, partly behind it, doesn't count in that view.
- The thresholds were tuned on one person's sketches of one model, those in `tests/fixtures/sketches/`.
