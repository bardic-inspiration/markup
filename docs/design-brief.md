# Design brief: sketch markup and collaboration tool

**Version:** 1.2
**Date:** 2026-12-23
**Status:** First version built. Section 14 records the answers to the open questions, and section 16 where the build departs from this brief's proposals.

How to read this brief:

- **Decided** marks a decision made in the design sessions.
- **Proposal** marks a suggested approach that hasn't been confirmed.
- **Open** marks a question still to answer.
- **Verified** marks a licensing or format fact checked against a primary source (section 15).

---

## 1. Vision

A clean, intuitive, aesthetically pleasing markup and collaboration tool for architects, designers, 3D modelers, game developers and other creative users.

It outputs data three ways:

1. **Visually:** images and PDFs.
2. **As vector markups** compatible with common review software (Bluebeam Revu and others).
3. **As instructions:** structured data (JSON) suitable as prompt data for AI-powered 3D modeling.

In its simplest form, the tool is a 2D canvas that lets users sketch over a base. Combined with a 3D model, it becomes an overlay system that tracks the user's camera in the modeling application as they pan and rotate, letting them "deposit" 2D canvases in a mirror of the model.

## 2. Scope and constraints

### What it is

- A sketch canvas over a base: an image, a PDF or a 3D model view.
- An overlay that tracks an external app's camera and stores canvases at their spatial locations once synchronization is calibrated.
- An importer for 3D models in common file formats, to use as a base.
- A display tool with two modes:
  - **Arctic mode:** Rhino-like whitewash, with enough shading to understand depth.
  - **Sketch wireframe:** a pseudo-wireframe drawn with the same ink engine as the markups, so the wireframe itself looks like a sketch.
- Simple drawing pens: any RGB color, lineweights, pressure, and simple linetypes (dashed, dotted).
- Perspective guides to assist drawing.
- Multiple users drawing, each with their own pen color.

### What it is not

- Not a 3D model creation app.
- Not a painting or art creation app. It's not Procreate.
- Not a true rendering app.
- Not a prompting tool. We don't solve prompting in the tool; we provide the markups.
- Not responsible for saving game state. The app stores only the spatial location of canvases.

### Constraints (Decided)

- **Local, open dependencies only.** No paid licenses and no cloud services. Building our own is an option.
- **No server in v1**, self-hosted included. A server can be explored later.
- **No Node for users.** Users don't install or configure Node. Node is only a build tool on the developer's machine.
- **Engineering:** DRY, separation of concerns. One implementation of each behavior, shared by every entry point.

### Proposal: further non-goals

- No brushes, blend modes or textures beyond the single pen.
- No geometry editing of the imported model.
- No photoreal materials, lights or shadows beyond what arctic mode needs.
- No built-in AI calls. The tool writes files; people or agents take them from there.

---

## 3. Users and scenarios

| User | What they bring | What they need back |
|---|---|---|
| Architects, landscape architects, designers | Massing models (Rhino and others), PDFs of drawing sets | Sketch-over perspectives, redlines for Bluebeam, instructions for AI model updates, images for slide decks |
| 3D modelers | Models in common formats | Sketches and comments tied to views |
| Game developers and playtesters | A running game | Sketch and handwritten comments pinned to scenes and camera positions |
| Reviewers (clients, consultants, teammates) | Nothing; they join a session | Simple pens and their own color |

### A. Plain 2D markup

1. Open an image or PDF sheet.
2. Sketch on it.
3. Export a marked-up PDF or image, vector markups for Bluebeam, or structured data.

### B. Architect perspective sketching

1. Pan around a massing model (in the app, or in Rhino with the camera synced).
2. At views worth drawing, switch to draw mode and sketch.
3. Each canvas is deposited at its camera position in a mirror of the model.
4. Hand the exported files to Claude, Codex or another agent, with a prompt or inside a documented repo, to update the model.
5. Batch export the canvases as images over the model for printing or a slide deck.

v1 assumes the model and the drawing happen on one pen-enabled machine (section 9).

### C. Game playtest comments

1. Playtest the game with the camera connector running.
2. At scenes worth commenting on, switch to draw mode and sketch or write.
3. Once synchronization is calibrated, each canvas keeps its spatial location.
4. Game state is saved outside the app.

### D. Revisit and review

Someone opens the project later, flies through the scene in camera mode, taps a canvas frame to return to its view, and adds a new layer on top.

---

## 4. Architecture

### 4.1 One system (Decided)

2D review and 3D are not separate modes. 2D review is a single viewport over a plane in a fixed top view. Image and PDF outputs, and structured data outputs, are built in from the beginning.

**Proposal:** an image or PDF base is a textured plane in the same scene as any 3D model. A 2D sheet is a canvas whose pose is an orthographic camera looking straight down at that plane. Every export works the same way for a top-view sheet and a perspective over a model.

### 4.2 Proposal: modules

Each module has one job and talks to the others through the core model.

| Module | Responsibility | Depends on |
|---|---|---|
| **core** | Data model, file format read and write, schema, validation, all exporters. Pure TypeScript: no DOM, no rendering, no shell. | Ajv, pdf-lib |
| **ink** | Turns raw points into stroke outlines (perfect-freehand), simplifies paths (paper.js). Used by the canvas, the sketch wireframe and the exporters. | perfect-freehand, paper.js |
| **canvas** | Pen input, tools (pen, erase, straightedge), undo and redo, drawing over a view. | core, ink |
| **scene** | three.js viewer: bases, arctic and sketch-wireframe modes, canvas frames, camera. | core, ink, three.js, rhino3dm, pdf.js |
| **ui** | The floating bar, layer list, export dialog. | canvas, scene |
| **shell** | Tauri: files, the loopback connector bridge, the command-line and automation interface. | core |
| **connectors** | Rhino plugin, game-engine plugins. Separate repos or folders, each speaking the same small pose protocol. | none of the above |

Two rules keep it DRY:

- The stroke model in **core** is the only source of truth. The canvas, scene, exporters and any future multiplayer read and write it; none keeps its own copy of what a stroke is.
- Every action has one implementation in **core**, whatever calls it. The Export button, the command line and the automation interface all call the same export function.

### 4.3 Working terms

- **Project:** bases, canvases, layers and settings, saved as one folder (section 7).
- **Base:** what a canvas sits on: an image, a PDF page, an imported model, or a live camera source.
- **Canvas:** one drawing surface with a **pose**.
- **Pose:** position, orientation, projection (perspective or parallel), field of view, aspect ratio, and the source's coordinate system.
- **Layer:** a project-wide group of strokes (section 5.4).
- **Stroke:** a style (color, lineweight, linetype, author, layer) and a list of points with pressure and time.
- **Calibration:** the transform between an external app's coordinates and the project's.

---

## 5. UX

The UI is fluid and simple, with as few buttons as possible.

### 5.1 Draw mode and camera mode (Decided)

- A simple toggle between **draw mode** and **camera mode**.
- A new file opens a single canvas in top view, in draw mode.
- In camera mode, the user moves around the scene. Tapping an existing canvas, by its marker or a part of it without ink, navigates to it. A tap on [ink in the model](#ink-in-the-model) picks that drawing.
- Switching to draw mode from anywhere in space creates a new canvas at that camera setting.
- Switching to draw mode on an existing canvas opens it instead of creating a new one.
- Goals:
  - users shouldn't accidentally create canvases with near-identical cameras when they mean to work on one;
  - the app shouldn't snap to an existing canvas when the user means to make a new, slightly different one.

**Proposal: deciding "on an existing canvas" by state, not distance**

- **Attached:** tapping a canvas, by its marker or a part of it without ink, flies the camera to its pose and attaches to it. Draw mode opens it.
- **Detached:** any camera move after that detaches. Draw mode then creates a new canvas, however close it is to an old one, so there's no unwanted snapping.
- **Near-duplicates:**
  - A new canvas that never gets a stroke or a note is dropped when the user leaves it.
  - A new canvas very close to an existing one shows the old one as a faint ghost, with a small "add to this one" chip that fades after a few seconds. Ignoring it keeps the new canvas.
- **Feedback:** the toggle shows its target ("new view" or the canvas's name) before the first stroke.
- **Open:** thresholds for "very close" (camera position, direction, field of view), to tune by testing.

### 5.2 Canvases in the scene (Decided)

In camera mode, canvases appear as simple, planar frames, distinct from the model: a blue outline with rounded corners, a very light transparent fill, and an icon in the center showing the camera angle.

**Proposal:**
- Each frame faces its camera and sits where the view's center ray first meets the model (or at a default distance), sized to that view's field of view.
- Frames behind the camera are hidden, and distant ones fade.
- A top-view sheet's frame lies flat over its plane, with a plan-view icon.
- Hover, or a long press with the pen, shows a thumbnail of the sketch.

### 5.3 Pens (Decided)

Fast, intuitive, simple sketching with minimal friction:

- one really great, responsive pen tool;
- a curated set of colors;
- a lineweight slider;
- erase is just a mode;
- an optional straightedge for clean straight lines.

The tool can use any RGB color. The interface ships with a curated set, which can be edited in config.

**Proposal:**
- One small floating bar holds the mode toggle, the layer chip, a pen chip, erase and straightedge.
- The pen chip shows the current color and weight. Tapping it opens the swatches, the lineweight slider and the linetype (solid, dashed, dotted).
- Pressure is always on, with one sensitivity setting in preferences. Where the pen has a side button, it holds erase.
- The palette lives in a plain JSON config file. A firm can keep one shared copy on its file share.

### 5.4 Layers (Decided)

Layers are project-level and created manually. They're for:

- returning to a markup after a meeting;
- layering multiple options in the same viewport (variations);
- separating ideas (building updates, landscape updates, entourage) that translate to different instructions.

**Proposal:**
- A layer is defined once and appears on every canvas, like a CAD layer. Each stroke belongs to one layer; new strokes go to the active layer.
- Each layer has a kind:
  - **Topic** (building, landscape, entourage): stacks with other topics; all show together.
  - **Option** (Option A, Option B): one option shows at a time, and flipping options flips every canvas at once.
  - **Round** ("after the client meeting"): named and dated automatically, so changes since a meeting are easy to see.
- The layer chip on the bar shows the active layer. Tapping it opens a short list with visibility toggles and "new layer".

### 5.5 Export (Decided)

The export controls are simple: one button and a choice of formats, like Save As. When a machine is operating the tool, a simple API returns the files needed in the format requested.

**Proposal:**
- The Export button opens one small dialog: formats (checkboxes), which canvases and layers (defaults to everything visible), and a destination folder.
- The automation interface is the same function, reached two ways:
  - **Command line:** the app binary takes `export <project> --format pdf,png,json,dxf --out <folder>` and runs without opening a window. Scripts and agents can call it, with no Node and no server.
  - **Loopback interface:** the same commands over the local connection the camera connectors use, for host apps and tools that drive a running session.

### 5.6 Words behind a sketch (Decided)

Notes collect the meaning of a sketch in the author's own words, and the app doesn't interpret them. People may also write their own prompt and attach the files, or work in a well-documented repository where the markups are just another layer.

**Proposal:**
- Every export is self-describing: a schema version and a short plain-language format description travel with it.
- Layer and view names carry most of the intent.
- An optional one-line caption per canvas is available, never required.
- A note is a few typed words pinned to the canvas, usually about a drawing: "volume, roof, plinth". Notes are never required either.

---

## 6. Features by module

### 6.1 Ink

- Stroke outlines with perfect-freehand, path simplification with paper.js.
- **Proposal:** undo and redo; erase by stroke and by area; a lasso to select and move strokes.
- **Open:** should lineweights map to real units (mm at plot scale) for AEC sheets, or stay screen-relative?

### 6.2 Bases

- Images and PDFs. **Proposal:** each PDF page is a base.
- 3D import in common formats. **Proposal:** glTF/GLB, OBJ, FBX, STL and 3DM through three.js loaders. **Open:** IFC and SketchUp in v1?

### 6.3 3D display

- **Arctic mode. Proposal:** flat white materials, soft ambient occlusion, one key light, optional edge lines.
- **Sketch wireframe. Proposal:** extract silhouette and crease edges per view, project them to 2D, run them through the ink module with slight jitter, and draw them under the markups. This is recomputed when the camera stops. **Open:** whether that delay feels acceptable.
- **Proposal:** a short acceptance test for each mode ("reads depth at a glance", "looks hand-drawn") so neither grows into a renderer.

### 6.4 Perspective guides

- **Proposal:** in 3D, vanishing points, horizon and ground grid come from the pose. On flat images, the user places one to three vanishing points. Near-straight strokes can snap toward the nearest guide direction.

### 6.5 Handwriting

- Handwriting is kept as ink in v1.
- Recognition has to run locally; MyScript is ruled out because it recognizes on its own servers (R2).
- **Proposal:** put recognition behind an interface and test a local model later.
- **Open:** is recognized text needed in v1?

### 6.6 Collaboration (Decided for v1)

- v1 is local only. Several people draw on one screen through Teams or Zoom screen and cursor sharing. No server.
- **Proposal:**
  - Remote participants draw with plain mouse input through the meeting tool's remote control, so they get no pressure. Each picks a pen color, and a quick "who's drawing" switch stamps the author on their strokes.
  - Strokes carry author and time fields from day one, so real multiplayer can be added later without changing the data.
  - Later, with a server: Yjs (MIT) syncing the core model.
- **Open:** asynchronous review with comment statuses, or real-time only? In v1, asynchronous review means passing the project folder around.

---

## 7. Project file (Decided)

JSON as the native format, saved as a folder that can also be zipped into one file for sending. The app opens either form.

```
site-review.markup/
  project.json        # schema version, units, up axis, layers, palette, base references
  canvases/
    view-03.json      # pose, caption, strokes grouped by layer
    view-03.png       # rendered image of canvas over base
  bases/              # copied or linked images, PDFs, models
  FORMAT.md           # plain-language description of the schema for people and agents
```

- **Strokes:** each stroke stores its style once, then its points as one flat number array (`[x, y, pressure, t, ...]`) at a fixed precision. Points are most of the data, and a flat array is several times smaller than one object per point.
- **Why JSON:** agents, three.js and every language read it natively, it diffs cleanly in a repository, and it maps directly to the core model.
- **Not chosen as native:** XML (same content, more bytes), DXF (no pressure, timing, camera poses or option layers; kept as an export), binary (smallest, but not readable or diffable; possible later as a cache).
- **Proposal:** stable IDs and sorted keys so diffs stay small.

---

## 8. Exports

| Output | Purpose | Proposal: format |
|---|---|---|
| Image | Slides, quick share | PNG and SVG, canvas over its base, single or batch |
| PDF | Print, record | Flattened PDF; batch export of all views as one multi-page PDF |
| Review markups | Bluebeam and other PDF reviewers | Standard PDF annotations in the PDF, plus an optional FDF (R3) |
| Structured data | Agents and scripts | JSON validated against a published JSON Schema |
| CAD | Underlay in Rhino, AutoCAD, Civil 3D | DXF, strokes as polylines on matching layers, one file per canvas |

Layers in exports (**Proposal**):
- Images and PDFs: one image per visible layer combination or per option.
- Review markups: each layer becomes a layer or subject in the PDF annotations. Revu's handling of layered annotations is unverified.
- Structured data: grouped by layer, then by view, so "Landscape updates" arrives as one set. Option layers are marked as alternatives not to combine.

### Proposal: structured export, first sketch

```json
{
  "schema": "markup/0.2",
  "project": { "units": "m", "up_axis": "Z", "source": "rhino" },
  "layers": [
    { "id": "L1", "name": "Building updates", "kind": "topic" },
    { "id": "L2", "name": "Option A", "kind": "option", "group": "scheme" }
  ],
  "views": [
    {
      "id": "view-03",
      "caption": null,
      "camera": {
        "position": [12.4, -30.1, 1.7],
        "target": [10.0, 0.0, 4.0],
        "up": [0, 0, 1],
        "projection": "perspective",
        "fov_deg": 50,
        "aspect": 1.5
      },
      "image": "view-03.png",
      "strokes": "canvases/view-03.json"
    }
  ]
}
```

- **Open:** should the export name the model objects a sketch touches (by raycasting strokes onto the imported model)? It helps agents a lot, but only works when the model is loaded in the app.

---

## 9. Camera sync and connectors

### What's under the pen (Decided)

Both, eventually:

- **v1:** draw over the app's own render of an imported copy of the model. The host connector streams only the camera, and the app's view follows it. This needs the least integration work.
- **Later:** draw directly over the host app's window. **Proposal:** a transparent, always-on-top window lined up with the host viewport, with a toggle to pass clicks through to the host. Tauri's support for this on each OS is unverified.

### Rhino

- **Verified:** RhinoCommon has a `DisplayPipeline.ViewportProjectionChanged` event, and the C++ SDK documents tracking camera changes with display conduits.
- **Proposal:** a small RhinoCommon plugin sends pose updates to the app over the loopback connection.
- **Verified:** three.js has a `Rhino3dmLoader` backed by rhino3dm.js (WebAssembly from openNURBS), so the same 3DM loads into the app. **Open:** how NURBS-only objects display without saved render meshes.
- **Verified:** Rhino.Compute can't render viewports headless, so pose streaming plus an in-app copy of the model is the practical route.

### Game engines

- **Verified:** Unreal's Remote Control API serves HTTP and WebSocket and can read properties exposed to Blueprint, Python or a Remote Control Preset. It's Beta and disabled by default in packaged builds. **Proposal:** use it in the editor and dev builds, and a small plugin elsewhere.
- **Proposal:** a small Unity package that sends the active camera's transform and projection.
- **Proposal:** connectors also send a scene or level name and an optional checkpoint tag.

### Calibration

- Rhino: right-handed, Z-up. three.js: right-handed, Y-up. Unity: left-handed, Y-up. Unreal: left-handed, Z-up, centimeters.
- **Proposal:** each connector declares its convention; the app stores one transform per source. Manual three-point calibration only when the in-app model and the host scene don't share an origin.
- **Proposal:** store the raw host camera beside the normalized pose, and test camera fidelity against Rhino first (R4).

### One machine in v1

A separate tablet talking to a desktop needs something listening on the network, which is a server under another name. **Proposal:** v1 runs on one pen-enabled machine; a second-screen tablet comes with future server work. **Open:** confirm this is acceptable.

---

## 10. Delivery (Decided)

v1 ships as a **Tauri desktop app**: an installer, no Node, no server. Tauri uses the operating system's web view (WebView2 on Windows) and is MIT or Apache-2.0 (Verified).

- The native side handles files, the command-line interface, and the loopback connection for connectors. It listens only on the loopback address, so nothing else on the network can reach it.
- **Proposal:** keep the web code independent of Tauri so it could also run inside a Rhino panel later, with no connection at all.

Ruled out for v1:
- **Plain HTML from a file share:** browsers won't load module scripts from `file://`, and Chrome 142 blocks local network requests from opaque origins, which would likely break camera sync.
- **Installable web app (PWA):** needs an HTTPS host.
- **Electron:** works, but bundles its own Chromium, so a much larger download. Kept as a fallback.

---

## 11. Stack

All dependencies are open source with no keys or usage fees. Licenses checked against the npm registry and model cards on 2026-12-21.

| Need | Library | License (Verified) |
|---|---|---|
| Language | TypeScript | Apache-2.0 |
| Desktop shell | Tauri | MIT or Apache-2.0 |
| Stroke outlines | perfect-freehand | MIT |
| Paths, simplification, 2D hit-testing | paper.js | MIT |
| 3D viewer and loaders | three.js | MIT |
| Rhino files | rhino3dm.js | MIT |
| PDF bases | pdf.js (pdfjs-dist) | Apache-2.0 |
| PDF export and annotations | pdf-lib | MIT |
| Schema validation | Ajv | MIT |
| IFC, if wanted | web-ifc | MPL-2.0 (file-level copyleft; using it is fine) |
| Multiplayer, later | Yjs, y-websocket | MIT |
| Handwriting, later | Transformers.js with TrOCR weights | Apache-2.0, MIT |

Ruled out:
- **tldraw:** custom license; production needs a paid key, and the hobby license keeps a watermark. The old 1.x line is MIT but was last released in April 2023.
- **MyScript iinkTS:** the client is Apache-2.0, but recognition runs on MyScript Cloud (per-request fees) or a licensed MyScript Server.

---

## 12. Risks

### R1. We build the canvas

No tldraw means our own canvas on paper.js and perfect-freehand. The core canvas is a camera-locked sheet over a 3D view, which whiteboard libraries handle poorly anyway. The cost is building the input layer (pointer events, pressure, palm rejection), tools, undo and redo, and 2D pan and zoom ourselves.

### R2. Local handwriting recognition

No local, open recognizer matches MyScript's quality.
- **TrOCR in the browser** (MIT weights, Transformers.js, ONNX Runtime Web): single text lines from images, English, large download.
- **OnlineHTR** (MIT): reads stroke data directly, but research-grade.
- **Chrome Handwriting Recognition API:** Chromium only, draft spec.
- **Tesseract.js:** printed text, weak on handwriting.
- **Open, unverified:** TrOCR's and OnlineHTR's weights come from IAM datasets with their own usage terms, to check before shipping.

### R3. Bluebeam interchange

- **Verified:** Revu's Markups List imports PDF, XML, BAX and FDF ("FDF files containing annotations generated from other PDF applications may also be imported") and exports BAX and FDF. BAX has no public schema that I found. XFDF isn't mentioned.
- **Proposal:** standard PDF annotations (Ink for pen strokes, Line and PolyLine for straight work, FreeText for notes) plus optional FDF.
- **To test:** a PDF Ink annotation has one width, so pressure taper is lost unless strokes are exported as filled shapes, which Revu won't treat as pen strokes. Needs a round trip in Revu before claiming compatibility.

### R4. Camera fidelity

Sketches only line up if the pose reproduces the view exactly: field of view versus lens length, aspect ratio, two-point perspective and shifted lenses in Rhino, parallel views.

### R5. One stroke model, many renderers

paper.js, three.js, the exporters and later Yjs each have their own idea of geometry. Keeping the stroke model in core, with everything else as a view of it, is the guard.

### R6. Scope creep

Arctic mode and the sketch wireframe sit at the edge of "not a rendering app". The acceptance tests in 6.3 are the guard.

---

## 13. Proposal: phasing

| Phase | Scope |
|---|---|
| P0 | Tauri app. Core model and file format. One scene with an image or PDF as a top-view plane. Canvas with the pen, curated colors, lineweight, linetypes, erase, straightedge, undo. Layers. Export button and command line for PNG, PDF and JSON. |
| P1 | Review markups (PDF annotations, FDF) tested in Revu. DXF export. Author stamping for shared-screen sessions. |
| P2 | 3D import, arctic and sketch-wireframe modes, draw and camera modes with canvas frames, batch export. |
| P3 | Loopback connector protocol, Rhino plugin first, then one game engine. |
| P4 | Perspective guides, local handwriting experiment, naming touched model objects. |
| Later | Drawing over the host window, server-based multiplayer, second-screen tablet. |

## 14. Open questions, answered

Answered 2026-12-22. These settle the matching **Open** marks in the sections above.

| Question | Answer |
|---|---|
| 1. One pen-enabled machine, or a separate tablet? | Any pointer: mouse, touch, pen tablet. The app doesn't solve for the cursor, only for what happens beyond it. |
| 2. First host for camera sync? | Blender. Free and open source first; paid apps such as Rhino later. |
| 3. Plot units or screen units for lineweights? | Screen. |
| 4. Real-time or asynchronous review? | Asynchronous. |
| 5. Handwriting recognition in v1? | No. |
| 6. Name the model objects a sketch touches? | Not yet; an engine can deduce that. The intent is not to draw *on* the objects but to project from one or several perspective viewports to interpret an overlay. The edges a drawing starts on do say [where it is](placement.md). |
| 7. Operating systems? | Windows. |
| 8. Open source? | Yes, Apache 2.0. |
| 9. A working name? | Still open. The build uses "Markup". |

Interface style: modern, clean, sharp, architectural, black and white, ink on paper. The ink is deep and rich; the interface is light as air.

## 15. Sources

Licenses (npm registry, checked 2026-12-21): perfect-freehand 1.2.3 MIT; paper 0.17.0 MIT; three 0.188.0 MIT; rhino3dm 9.2.0 MIT; pdfjs-dist 6.5.438 Apache-2.0; pdf-lib 1.17.1 MIT; ajv 8.20.0 MIT; web-ifc 0.0.81 MPL-2.0; yjs 13.6.33 MIT; y-websocket 3.1.0 MIT; @huggingface/transformers 4.3.2 Apache-2.0; onnxruntime-web 1.31.1 MIT; tesseract.js 7.0.0 Apache-2.0; typescript 7.1.2 Apache-2.0; @tauri-apps/cli 2.13.1 Apache-2.0 OR MIT; electron 45.8.2 MIT; iink-ts 5.0.0 Apache-2.0; @tldraw/tldraw 1.29.2 MIT (last 1.x, 2023-04-01).

- Tauri: https://github.com/tauri-apps/tauri
- tldraw license: https://tldraw.dev/legal/tldraw-license
- tldraw license keys: https://tldraw.dev/sdk-features/license-key
- tldraw pricing: https://tldraw.dev/pricing
- MyScript iink web: https://developer.myscript.com/doc/interactive-ink/4.5/web/overview/introduction/
- MyScript cloud pricing (older forum post): https://developer-support.myscript.com/support/discussions/topics/16000031825
- TrOCR handwritten model card: https://huggingface.co/microsoft/trocr-base-handwritten
- OnlineHTR: https://github.com/PellelNitram/OnlineHTR
- Chrome Handwriting Recognition API: https://developer.chrome.com/docs/web-platform/handwriting-recognition
- Bluebeam Markups List: https://support.bluebeam.com/user-manual/menus/window/markups-list.html
- Bluebeam bFX guide: https://support.bluebeam.com/revu/resources/bfx-guide.html
- RhinoCommon ViewportProjectionChanged: https://developer.rhino3d.com/api/rhinocommon/rhino.display.displaypipeline/viewportprojectionchanged
- Rhino camera tracking with conduits: https://developer.rhino3d.com/guides/cpp/tracking-camera-changes-with-conduits/
- RhinoAnywhere thread (Rhino.Compute headless note): https://discourse.mcneel.com/t/rhinoanywhere-full-rhino-modeling-on-the-web-open-source-project/168713
- Rhino 8 WebView2: https://discourse.mcneel.com/t/webview2-rhino-8-python-or-c/193763
- three.js Rhino3dmLoader: https://threejs.org/docs/pages/Rhino3dmLoader.html
- three.js forum on `file://` loading: https://discourse.threejs.org/t/can-i-offline-runthe-example-html/53018
- Unreal Remote Control: https://dev.epicgames.com/documentation/unreal-engine/remote-control-for-unreal-engine
- Chrome Local Network Access: https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access
- Chrome 142 local network changes: https://workadventu.re/tech/chrome-142-local-scripts-fix/
- MDN secure contexts: https://developer.mozilla.org/en-US/docs/Web/Security/Secure_contexts

## 16. As built

Where the first version departs from the proposals above, and why.

| Proposal | Built | Reason |
|---|---|---|
| paper.js for simplifying and hit-testing (4.2, 11) | Small functions in `src/ink` | paper.js drops pressure and time when it simplifies, and hit-testing a polyline is a few lines. One less idea of geometry to keep in step (R5). |
| Frames sit where the view meets the model (5.2) | Frames hang about a quarter of the way from their camera to the model | At the surface, a frame is as big as what the view saw, so it covered the building. |
| Bases copied or linked (7) | Always copied | A folder or zip passed to a reviewer has to be complete. |
| One transform per source, three-point calibration (9) | Each connector declares its axes and units; no manual calibration | "Send model" exports from the same scene the camera comes from, so the two already share an origin. |
| Rhino plugin first (13, P3) | Blender add-on first | Answer 2. |

### Visual design

The interface style in section 14 is carried by one idea: a studio table. The model stands on it, and the controls are pieces of white card lying around the model in the same light.

- **Black means "here".** The mode you are in and the tool in your hand are solid black. Options that are on are gray. Nothing else is filled.
- **No outlines on controls.** Sharp-cut card, one shadow direction, one typeface (Host Grotesk).
- **Arctic mode** has a table that takes the model's shade, and a sun shadow that stays while the view moves. The table is a little darker than lit faces, so white models stand out. Edge lines fade where detail gets smaller than a few pixels.
- **Sketch mode** follows drafting lineweights: heaviest where the form ends against space, then overlaps, then folds. Shade is hatched.
- **Canvases in the scene** (5.2) are clear films that carry their ink, not only a frame. The blue outline and the marker are as decided.
- **Examples** open from the blank sheet: a building for architects, a chair for product designers.

Two additions support answers 4 and 6:

- **Merging.** Opening a returned copy of the open project offers to merge it. Ids are unique across copies, and deletions are remembered so a merge doesn't revive them. A saved stroke or note keeps a time for each part of it that is changed: where it is, what it is part of (drawing and layer), and what a note says. Where copies differ, the later change of each part wins, so a note keeps new words when the other copy moves its drawing. The times come from comparing with the project as last opened, saved, sent or merged, whenever a copy goes out or comes in. No edit has to record anything, a change is as late as the save, send or merge after it, and undoing something others already have counts as a change. A time is never older than the one it replaces, in case that came from a clock that runs ahead. When neither copy has the later time, as in copies from before 0.2, the copy saved later wins, as it does for view names, captions and layer names.
- **Merging what was rubbed out or brought back.** The pieces of a line that was partly rubbed out are merged as versions of that line: they go where the other copy moved, split or joined it. They are recognized by the moment each point was drawn. When both copies rub out parts of one line, both sets of pieces stay. Ink and notes that come back after their deletion was sent, as undo does, get a new id, because the old one stays deleted everywhere. Not everything comes back this way: a layer, view, sheet or model whose deletion was sent goes again with the reply, along with its ink, and a distance that was sent and then undone returns with it.
- **A camera a program can use.** Every exported view carries its camera as numbers and matrices, and separate images of the view, the ink and both. `FORMAT.md` says in what order to model from sketches, how to turn a stroke into rays, and how to set up a view's camera in Blender and three.js.

Not verified yet: a round trip of the review PDF in Revu (R3), and the Unity and Unreal conventions in the connector protocol.

### Drawings, notes and distances

The [format](../schema/FORMAT.md) keeps three things beside the ink: which strokes were drawn as one thing, notes, and distances set by hand.

- **What makes a drawing.** A stroke joins the last drawing on its canvas when it has the same layer and author, starts within 4 seconds of that drawing's last point, and comes within 1.6% of the canvas width or 13% of the extent of the two together, whichever is more. Otherwise it starts one. This is settled when the pen lifts and never revisited. On the sketches of the spike it agrees with 30 of 37 choices its prototype and user made. The prototype also recognized heads and bodies; the app doesn't interpret what is drawn.
- **A drawing is named after its first stroke**, so two copies of a 0.1 project get the same drawings when each is opened, and still merge.
- **Notes point at a drawing, not at strokes.** Erasing gives the pieces of a stroke new ids, and the pieces keep their drawing.
- **Words outlive lines.** Deleting ink keeps the notes about it, which then read as notes on the view. If the ink comes back, so does the tie. Deleting a layer deletes its notes.
- **A drawing is always on one layer.** Moving it takes its notes along, and moving part of it splits that part off. When copies disagree, merging puts all of it on the layer of its stroke regrouped last. Ink that one copy moved to a layer the other deleted stays where the other had it.
- **Select picks what was drawn as one thing.** A tap picks the drawing, a second tap the one line, and a lasso the lines inside it. Drawings show only when picked: a list of them is one more panel for something people rarely need.
- **The grouping can be put right.** *Split off* gives part of a drawing a new id, without its notes or slide. *Join* makes drawings on one layer into one: it takes the id of the earliest, all their notes and the latest slide. Both survive a merge. When the other copy later put some of the strokes joined elsewhere, those stay out of the join.
- **A merge never leaves a distance on a drawing that nobody gave one.** A slide doesn't say which strokes it was for, and a join can bring one along. So when copies regrouped a drawing differently and the distance may have been for ink that is elsewhere now, it goes, and has to be set again. When the other copy joined all of the drawing to another, the distance goes along, and the later of the two counts. One case can't be told: when a part is split off, given a distance and joined back between two saves, nothing in the file shows it.
- **A note has no review status.** The view's covers it: two places to say "done" would disagree.
- **Making and changing a note.** A tap with the Note tool (`N`), beside Select in the bar, sets the pin and opens a text field there. Enter or a press elsewhere keeps it, `Ctrl+S` keeps it and saves, Shift+Enter starts a line, Escape leaves things as they were, and an empty note isn't kept. A tap on a note, with Note or Select, opens it; its bar has Delete. Dragging the pin moves it. Making, editing, moving and deleting are one undo step each.
- **What a note is about** is chosen when its pin is put down: the nearest visible drawing within 2.5% of the canvas width, on whose layer the note goes, or else the view, on the active layer. While a note is open, its drawing has the selection's dashed box.
- **How a note looks.** Black Host Grotesk with a white halo, up and to the right of a small black dot, or on the side with room. No card and no color. Lines break at 32 characters between words (`noteLines` in `src/core/notes.ts`, for every renderer), so nothing has to measure text for them to agree. It is 15 screen pixels high when made, stored in canvas pixels as a lineweight is. Notes hide with their layer and work the same on sheets.
- **Notes in exports.** PNG pictures, saved previews and `images/<view>.png` draw them over the ink, as on screen; `<view>.ink.png` stays ink alone. SVG has a dot and a `<text>` in the group of their layer. JSON has them as data. PDF, Review PDF, FDF and DXF leave them out, and an export to one of those, of views with notes, warns. Each of the four would need text handling of its own (fonts in PDF, appearance streams in annotations, styles in DXF) and a check in the software that opens it, and an agent in Blender or three.js reads the JSON.

### Ink in the model

Drawings that Markup [can place](placement.md) show as lines in the model.

- **In draw mode** you see what the *other* views placed, under the canvas you are drawing on. That is how one view guides the next.
- **In camera mode** you see all of it. A film, and the canvas you are standing in, then carry only the ink that isn't placed, so each stroke shows once.
- **One lineweight.** Placed lines are solid, in the ink's color, and 2 screen pixels wide at any distance or zoom. Behind the model they are thinner and faint, in Arctic and in Sketch. Ink a little behind a surface (0.6% of the model's radius) counts as on it, since a hand is never exact.
- **Hidden layers** hide their ink here too, and so do options that aren't showing.
- **Notes** show in camera mode, so that words from several views gather around the part they are about. A note about a placed drawing is beside its ink, at the point drawn nearest its pin. A note about the view, or about ink that isn't placed, is on the surface under its pin; where there is none, and on a sheet, it stays on its film (`noteSpots` in `src/core/notes.ts`). They look as on a canvas, 15 screen pixels high at any distance, and are never faint, also behind the model. Words that would cover another note's words or pin move up, or down if they hang below their pin, with a thin line back to it. They follow hidden layers, the toggle and a drawing being moved. Without a model there are none.
- **The toggle** (`I`) is in both modes, on at start and not saved. It is left out on sheets and without a model, where it would do nothing.
- **The title block** says "3 of 4 in the model", counting the drawings on layers that show. Its tooltip says what helps when some aren't placed.
- **Exports and previews** show a view's own ink and nothing from others. Placed ink is a layer of its own that only the screen gets, apart from the scene that pictures and depths are drawn from.
- **Nearer or farther** is a plane to drag, not a number to type: from beside the sight lines, how far is something you can see. The camera swings 60° off the drawing's sight line, a little above. The plane is square to the drawing's view, around its ink, with thin lines back to the eye and a handle, in the interface's blue. A label gives the distance from that view in project units.
  - **What it takes.** One whole drawing: *Select* one in Draw, or tap placed ink in Camera. A tap in camera mode goes to the first of these under it: a note, which goes to its view; a frame's marker; placed ink; the rest of a frame.
  - **The drag** keeps the pointer on the sight line, and seen straight along it, up is farther. It stops within 7 screen pixels of the computed place. One drag is one undo step.
  - **Getting out.** *Done*, `Esc` or a tap on nothing. A drawing picked in Draw goes back to its view with *Done*, `Esc` or `Tab`.
- **Markup finds where ink is, and an agent finds what it is.** No drawing turns into a person, a column or any other form.
- **Places in the JSON export** give an agent each drawing's straight lines, plane and box, labeled as computed, and not every placed point: it needs the edges, and has the strokes for the rest.
- **No second pane** beside the canvas, as the spike's prototype had. Tab already swaps between the two, and two live 3D views would halve both.
