# Markup format 0.2

These files hold freehand sketches drawn over drawings and 3D views, with the exact camera behind each one. The sketches are instructions from a person: read them the way you would read ink on a printed perspective.

## Files

In an export:

- `markup.json`: start here. Layers, views, cameras, an index of what was drawn where, and each view's [drawings](#computed-places) with where Markup works out they are. Validates against `markup.schema.json`.
- `images/<view>.png`: the sketch and its notes over the view. `<view>.base.png` is the view alone, `<view>.ink.png` the ink alone on transparency. All three line up pixel for pixel.
- `canvases/<view>.json`: the strokes and notes.

In a project folder: `project.json`, `canvases/`, and the original images, PDFs and models in `bases/`.

## Layers

`markups` groups the ink and the notes by layer, then by view, so everything about one topic arrives together. The layer's name says what it is about. Its kind says how to combine it:

- `topic`: read together with the other layers.
- `option`: one of several alternatives. Never combine options that share a `group`; each is a separate proposal.
- `round`: comments from one review, dated.

## Drawings and notes

A stroke's `drawing` says which strokes were made as one thing: they share an id. Markup groups them as they are drawn, by layer, author, pause and distance. It doesn't say what the drawing shows. A drawing is always on one layer.

A note is a few words someone typed, pinned at `at` in canvas pixels. Its `drawing` is the drawing it is about, or null when it is about the whole view. If no stroke has that drawing any more, read the note as one about the view. `markups` lists each layer's notes with their text, so you can read them before opening a canvas. `bounds` is null where a layer has notes and no ink.

`slides` on a canvas are distances that a person set for a drawing: from the camera, along the view axis, to the middle of the drawing's box, in project units. A null `distance` was reset. Ignore a slide whose drawing has no strokes.

## Computed places

In an export, each view in `markup.json` lists its `drawings`: the `id`, the `layer`, the ids of its `strokes` and of the `notes` about it, the `bounds` of its ink in canvas pixels, and `computed`, where it is in the model.

```json
"computed": {
  "how": "edges",
  "support": 0.82,
  "lines": [{ "stroke": "s-4k1x9a", "from": [-14.5, -5.3, 11.2], "to": [-14.5, 11.5, 11.2] }],
  "plane": null,
  "box": { "min": [-14.6, -5.4, 11.2], "max": [-6.0, 11.6, 17.0] }
}
```

Markup works this out from the ink and the model. It can be wrong: the strokes are the source of truth. It doesn't say what a drawing shows.

- `computed` is null for a drawing that isn't placed. Read it from its strokes.
- `how` is what fixed it. `edges`: lines that start on edges of the model. `views`: lines that agree with those placed from other views. `ground`: the level surface it stands or lies on. `hand`: the distance a person set in its slide.
- `support`, from 0 to 1, is how much backs the place. A `ground` place has the least that places anything, 0.3; a `hand` place has 1.
- `lines` are the straight lines found in the drawing, each with the stroke it is part of. Ink that isn't a straight line has none.
- `plane` is `{ "point", "normal" }` for a drawing that stands, lies flat or was put there by hand without lines: all its ink is on that plane. Otherwise null.
- `box` is around all its ink, along the world axes.

Places come from every view of the project, also views and layers left out of the export.

## Coordinates

World space is right-handed, Z up, in the project's `units`. Canvas space is pixels, origin top left, y down, `size` wide and high.

A stroke's `points` is one flat list, four numbers per point: x, y, pressure (0 to 1), milliseconds since the stroke began. Rubbing out part of a stroke leaves pieces, and each piece's `time` is when its own first point was drawn.

## Modeling from sketches

Work in this order:

1. Read the notes, the views' captions and the layer names. Then look at every view with its ink.
2. Name the parts, and say which drawings belong to which.
3. Read where Markup [placed](#computed-places) each part's drawings. Take it as a first reading, and check it against the pictures.
4. For each part, find the edges of the model it starts from. Keep the faces the model already fixes.
5. Fit the remaining sizes to the ink, one view at a time.
6. Compare the views. If they disagree a lot, the reading is probably wrong.
7. Model it plainly, with no detail that wasn't drawn or said.
8. Lay the ink over the result through the same cameras, and look.
9. Report what you added that nobody drew, what you left out, and what is unclear.

Notes outrank any guess from the ink.

Loose sketches are good for massing, never for dimensions: three views of one new volume on a building 36 m long agreed within about 2.5 m.

Don't cast the ink onto the surface behind it and model what lands there. That fails for anything that isn't in the model yet.

## From a stroke to the model

Strokes are drawn on the picture plane, not on objects. Each point stands for a ray from the camera into the scene: where it lies along that ray comes from the edges of the model the part starts from, or from another view that shows the same thing.

For a point (x, y) on a canvas of size (w, h):

1. Normalize: `u = 2x/w - 1`, `v = 1 - 2y/h`.
2. Take `right = normalize(cross(target - position, up))`, `forward = normalize(target - position)`, `true_up = cross(right, forward)`.
3. Add the lens shift: `u += shift[0]`, `v += shift[1]`.
4. Perspective, with `t = tan(fov_deg / 2)`: the ray starts at `position`, direction `forward + right * u * t * aspect + true_up * v * t`.
5. Parallel: the ray starts at `position + right * u * height * aspect / 2 + true_up * v * height / 2`, direction `forward`.

`view_matrix` and `projection_matrix` describe the same camera, column-major, OpenGL convention: `clip = projection * view * [X, Y, Z, 1]`, then divide by w.

A view with a `base` is a flat sheet seen from straight above. Its canvas pixels are the pixels of the image, or the points of the PDF page.

## In Blender and three.js

Render a view at its `size`, and lay `images/<view>.ink.png` over the result.

**three.js.** Take the two matrices as they are. The world stays Z up: in a Y-up scene, a point (x, y, z) is (x, z, −y).

```js
const camera = new THREE.Camera();
camera.matrixAutoUpdate = false;
camera.matrixWorldInverse.fromArray(view_matrix);
camera.matrixWorld.copy(camera.matrixWorldInverse).invert();
camera.matrix.copy(camera.matrixWorld);
camera.projectionMatrix.fromArray(projection_matrix);
camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
```

**Blender.** The world is the same. `matrix_world` is the inverse of `view_matrix`, which is listed by columns. Set the render resolution to `size` and leave `sensor_fit` at `AUTO`. With `a = aspect`:

- Perspective: `angle = 2·atan(tan(fov_deg/2)·max(1, a))`
- Parallel: `type = "ORTHO"`, `ortho_scale = height·max(1, a)`
- `shift_x = shift[0]·min(1, a)/2`
- `shift_y = shift[1]·min(1, 1/a)/2`

## Review

`review.status` is where a view stands: `open`, `accepted`, `rejected` or `done`. `host` is the camera as the modeling application or game reported it, with the scene name and checkpoint if it sent them. A note has no status of its own; its view's covers it.

## Copies and versions

Ids stay the same in every copy of a project. `removed` in `project.json` lists the ids of strokes, notes, views, layers and bases deleted after they were saved, so merging copies doesn't bring them back. `changed` on a stroke or a note says when each part of it was last changed after it was saved or sent: `place` for its `points` or `at`, `group` for its `layer` and `drawing`, `words` for a note's `text`. A part without a time is as first drawn or written. Where two copies differ, the later time counts for each part on its own, and none is older than any. When part of a stroke is rubbed out, the pieces have new ids and keep the moment each point was drawn. Of two slides for one drawing, the later `time` counts.

Markup opens projects in format 0.1, which has no drawings, notes or slides, and saves them in 0.2. Versions of Markup that read only 0.1 refuse 0.2.
