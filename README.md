# Markup

Sketch over images, PDFs and 3D models, then hand the sketch on: as pictures and PDFs, as markups that review software can edit, or as structured data with the exact camera behind every line.

![Red markups over a model of a library: the reading room pushed out, the pier crossed out](docs/library.png)

| Sketch mode | Camera mode |
|---|---|
| ![A tubular steel chair drawn in ink, its shade hatched](docs/chair.png) | ![The library on its contour model, with drawn views hanging in space](docs/site.png) |

Markup is a Windows desktop app. It has no server, no account and no cloud services. The full intent is in the [design brief](docs/design-brief.md).

## Install

Download the latest `markup-windows` build from the [Actions tab](https://github.com/bardic-inspiration/markup/actions/workflows/build.yml) and run the setup file. It installs for your user only and needs no administrator rights. The installer isn't signed, so Windows will ask you to confirm.

## Use

Markup opens on a blank sheet. Draw, or drop in an image, PDF, model or project. Two examples are there to look around in: a library on its site and a chair.

- **Draw and Camera** (Tab) are the two modes. In Camera you move around; Draw starts a new canvas from exactly there. Blue frames are canvases already in the scene: tap one by its marker, or where it has no ink, to go back to it.
- **The pen** has color, lineweight and linetype behind one button. Weights are screen pixels, so the line under your hand is the same at any zoom.
- **Select** (S) takes a whole drawing, the lines made as one thing, with a tap, and one line with a second tap. A lasso takes the lines inside it. Drag what is selected to move it. *Split off* makes part of a drawing one of its own, and *Join* makes drawings on one layer into one.
- **Note** (N) pins a few typed words to the canvas: tap, type, and press Enter. Shift+Enter starts a line, Escape leaves things as they were. A note is about the drawing beside its pin, or else about the view. Tap a note to change or delete it, and drag its pin to move it. In Camera, the notes of all views gather in the model while *Ink in the model* is on: beside their drawing where it is placed, or else on what is under their pin. Tap one to go to its view.
- **Ink in the model** (I) shows drawings where they are in the model, faint where the model hides them. In Draw you see what your other views placed, to draw the next one over it; in Camera you see all of it. The title block counts how many of a view's drawings are placed. To place more, start a line on an edge of the model, or draw the same thing from another view. [How it works](docs/placement.md).
- **Nearer or farther** corrects how far away a drawing is. Tap its ink in Camera, or pick the whole drawing with Select and press the button. The camera swings to its side: drag the blue plane along the lines back to the eye it was drawn from. It stops lightly where Markup had it, and *Reset distance* returns it there. This also places a drawing that Markup couldn't.
- **Layers** run through the whole project. A *topic* shows with the others, an *option* is one of several alternatives, and a *round* is everything from one review.
- **Arctic and Sketch** are two ways to see a model: a white card model in studio light, or a drawing in the same ink as your lines, with hatched shade.
- **The title block** holds the view's name, an optional caption and its review status.

Press `?` in the app for all shortcuts.

Models: glTF/GLB, OBJ, FBX, STL, DAE and 3DM. Rhino files need saved render meshes, so shade the view before saving.

### Reviewing with other people

*Save a copy to send* writes the project as one `.markup.zip`. The reviewer opens it, draws, sets statuses and sends it back. Open their copy while yours is open and Markup offers to merge it: new ink, notes and views are added, deletions on either side are kept, and the later status wins. Moving, splitting, joining and rewording survive too, whichever copy was saved later. Where a line or note is, which drawing and layer it belongs to, and what a note says each count on their own: if both copies changed the same one, the later change wins. The time of a change is when it was saved, sent or merged. Of view names, captions and layer names, the copy saved later wins. Everyone needs a version of Markup that reads the same format: this one saves format 0.2 and also opens 0.1.

### Blender

1. In Blender 4.2 or later, go to Preferences > Get Extensions > Install from Disk and pick `markup-blender.zip`, from the same download as the installer.
2. In the 3D viewport, open the sidebar (N), then the Markup tab.
3. **Connect** makes Markup's camera follow the viewport. **Send model** shows the scene in Markup; send it again after changes.

Other hosts can be added by speaking the [connector protocol](connectors/PROTOCOL.md).

## Exports

| Format | What it's for | Notes |
|---|---|---|
| PNG, SVG | One picture per view | Yes |
| PDF | All views in one file. Pages that came from a PDF stay vector. | No |
| Review PDF | Standard Ink and Line annotations with author, layer and status | No |
| FDF | The same annotations alone, to import onto the original PDF | No |
| DXF | Linework on layers. Plans are at true size and position. | No |
| JSON | `markup.json`, strokes, cameras, images and where drawings are in the model, for agents and scripts | Yes |

The JSON export explains itself: it carries [a format description](schema/FORMAT.md) and [a JSON Schema](schema/markup-0.2.schema.json). The description says in what order to model from the sketches, and how to set up each view's camera in Blender or three.js.

### Command line

```
markup export site-review.markup --format pdf,json --out exports
markup export site-review.markup.zip --format png --view "Courtyard approach" --layer Landscape --out exports
markup merge site-review.markup from-ada.markup.zip from-ben.markup.zip
```

It runs without a window, prints the files it wrote, and exits with 1 if something went wrong. In PowerShell, add `| Out-Host` so the prompt waits for it.

## Settings

`%USERPROFILE%\.markup\config.json` holds the ink colors, pen pressure and your name. Set `palette_file` to a JSON list of colors on a file share, and everyone who points at it gets the same palette.

## Develop

You need Node 22 and Rust. Node is only a build tool; the app doesn't use it.

```
npm ci
npm run app         # the desktop app, reloading as you edit
npm run dev         # the same page in a browser, without files or connectors
npm run check       # tests, types and build, as CI runs them
npm run app:build   # the installer
npm run examples    # rebuild the example projects
```

| Folder | |
|---|---|
| `src/core` | Data model, file format, camera math, [placing drawings](docs/placement.md), exporters, commands. No DOM. |
| `src/ink` | Points to outlines, erasing, the hand-drawn look. No DOM. |
| `src/canvas` | Tools, pointer input, drawing in 2D |
| `src/scene` | three.js: models, sheets, arctic and sketch modes |
| `src/ui`, `src/shell` | The interface; what differs between the desktop and a browser |
| `src-tauri` | Files, command-line launch, the connector bridge |
| `connectors` | The protocol and the Blender add-on |
| `examples` | The example projects, and in `make` the code that models and marks them up |

After `npm run examples`, open each project folder in the app and save it, which redraws the pictures of its views.

`tests/fixtures.blender.py` regenerates the cameras that `tests/blender.test.ts` checks ours against.

## License

[Apache 2.0](LICENSE). The libraries in the interface and their licenses are listed in `THIRD-PARTY.md`, installed beside the app. The Rust crates are in `src-tauri/Cargo.lock`.
