# Markup format 0.2

These files hold freehand sketches drawn over drawings and 3D views, with the exact camera behind each one. The sketches are instructions from a person: read them the way you would read ink on a printed perspective.

## Files

In an export:

- `markup.json`: start here. Layers, views, cameras, and an index of what was drawn where. Validates against `markup.schema.json`.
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

## Coordinates

World space is right-handed, Z up, in the project's `units`. Canvas space is pixels, origin top left, y down, `size` wide and high.

A stroke's `points` is one flat list, four numbers per point: x, y, pressure (0 to 1), milliseconds since the stroke began. Rubbing out part of a stroke leaves pieces, and each piece's `time` is when its own first point was drawn.

## From a stroke to the model

Strokes are drawn on the picture plane, not on objects. Each point stands for a ray from the camera into the scene. To interpret a sketch in 3D, cast its rays into the model, or intersect rays from two or more views that show the same thing.

For a point (x, y) on a canvas of size (w, h):

1. Normalize: `u = 2x/w - 1`, `v = 1 - 2y/h`.
2. Take `right = normalize(cross(target - position, up))`, `forward = normalize(target - position)`, `true_up = cross(right, forward)`.
3. Add the lens shift: `u += shift[0]`, `v += shift[1]`.
4. Perspective, with `t = tan(fov_deg / 2)`: the ray starts at `position`, direction `forward + right * u * t * aspect + true_up * v * t`.
5. Parallel: the ray starts at `position + right * u * height * aspect / 2 + true_up * v * height / 2`, direction `forward`.

`view_matrix` and `projection_matrix` describe the same camera, column-major, OpenGL convention: `clip = projection * view * [X, Y, Z, 1]`, then divide by w.

A view with a `base` is a flat sheet seen from straight above. Its canvas pixels are the pixels of the image, or the points of the PDF page.

## Review

`review.status` is where a view stands: `open`, `accepted`, `rejected` or `done`. `host` is the camera as the modeling application or game reported it, with the scene name and checkpoint if it sent them. A note has no status of its own; its view's covers it.

## Copies and versions

Ids stay the same in every copy of a project. `removed` in `project.json` lists the ids of strokes, notes, views, layers and bases deleted after they were saved, so merging copies doesn't bring them back. Of two slides for one drawing, the later `time` counts.

Markup opens projects in format 0.1, which has no drawings, notes or slides, and saves them in 0.2. Versions of Markup that read only 0.1 refuse 0.2.
