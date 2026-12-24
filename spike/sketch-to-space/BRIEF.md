# Brief: sketches in space, and words pinned to them

**Date:** 2026-12-24
**Status:** Findings from a spike, to write a spec from. Nothing here is built into the app.

It uses the marks of the [design brief](../../docs/design-brief.md):

- **Decided** was settled with the project owner in the session.
- **Proposal** is a suggestion nobody has confirmed.
- **Open** is a question still to answer.
- **Verified** was checked against a source or the code.

---

## 1. In short

The question was how a person can see where their sketches land in the model while they draw the next one, and how a set of perspective sketches can guide an agent working in Blender, Rhino or code.

1. **Lines of a building can be placed without knowing what they are.** They start on edges that already exist, and they run in the building's directions. Those two facts fix them in space.
2. **An agent can model from the sketches, if it also gets words.** Three loose views and one sentence were enough to model a volume, a roof extension and a plinth extension.
3. **Guessing what a drawing is does more harm than good.** The app should work out *where* ink is. The agent works out *what* it is, from the ink, the words and the model.
4. **Words are the missing half.** Next step: notes pinned to ink, and later, talking while drawing.

![Red sketch lines from thirteen views, lying on the library model](images/placed.jpg)

*Left: the last sketch over its view. Right: every sketch in its place, from another angle.*

## 2. Decisions

| | Decided |
|---|---|
| Role | Markups supplement a prompt. They are never the only information an agent gets. |
| Split of work | The app finds where lines are. The modeling agent finds what they are. |
| Ink stays ink | No drawing turns into a person, column or other form by itself. Reading shapes was useful for testing and is off by default. |
| New things | People mostly draw things that aren't in the model yet. Placement must not depend on something being behind the line. |
| No setup | Nobody should answer questions or place a working plane before drawing. Corrections come afterwards and are optional. |
| Correction by hand | A drawing can be slid nearer or farther along its sight lines, on a visible plane. For objects, size changes with distance. |
| Grouping | Lines cluster by themselves, but overlapping drawings made at different times must be separable. Each drawing is a layer-like item that can be picked, split and joined. |
| What the agent gets | *Volume*: place, size, rough shape. *Ink*: the original vectors, for nuance. *Context*: the model, documents and prompt. |
| Text | Notes are pinned and sit with the ink they belong to (section 6). |

## 3. What was learned

### Placement

| Approach | Result |
|---|---|
| Cast ink onto the model behind it | Fails for new objects. The line smears along the ground and the far walls. |
| Stand each drawing upright where it meets the ground | Works for freestanding things. Fails for anything attached to a building, and for level parts such as a pedestal. |
| One plane per part: level for flat ovals, upright for what rises | Works for round bases. A ring of known position was found within 2 cm. |
| Recognize the thing, then use its usual size | People land well, because a person is a ruler. Building lines were turned into columns and people. |
| **Start edges plus building directions** | The best result for architecture. No recognition needed. |

- **Hands place things left to right well, and in depth badly.** Never trust size alone as distance.
- **One view can't separate size from distance.** A small thing near and a large thing far draw the same. Touching the model settles it. So does a second view.
- **A second view helps most when it looks from a very different angle.** An overhead view fixes a round base, and a low view fixes its height.
- **For people, heads match best across views**, better than feet or outlines.

### The building extension

Said by the person who drew it: *"I drew a volume on top of the building, an extension of the roof toward the hillside, and an extension of the foundation plinth to go with it."*

Each view was fitted alone, then all three together (`modeling/fit.py`). Meters.

| | View 11 | View 12 | View 13 | Together |
|---|---|---|---|---|
| Volume, one end (y) | −3.3 | −5.8 | −5.7 | −5.3 |
| Volume, hill end (y) | 11.5 | 12.2 | 11.5 | 11.5 |
| Volume, top (z) | 16.8 | 17.8 | 16.2 | 17.0 |
| New roof edge (y) | 21.6 | 22.8 | 20.6 | 21.7 |

- Loose sketches agreed within about 2.5 m on a building 36 m long. That is good enough for massing, and not for dimensions.
- With the volume's sides left free as well, they came out 0.1 m and 0.5 m from the bar's own faces. The reading wasn't forced.
- Modeling it exposed something no sketch showed: at the west end the hill comes within half a meter of the new roof's underside.
- The agent had to add things nobody drew: blades to carry the roof, and a cut in the hill. It should list such additions every time.

![Sketch lines over the modeled extension from three views, and a fourth view from the hill](images/extension.jpg)

*Blue: modeled from the sketches. Red: the ink. The last picture is a view nobody drew.*

### How far to trust this

- One model and one person's hand. **The thresholds were tuned on the same sketches that test them.** Expect worse on new input until they are tested on other models and hands.
- The fitted positions are a consistent reading, not a measured truth. Only the ring, the roof edges and the test frame have known answers.

## 4. How lines are placed

The method is in `prototype/wire.js`. It is worth reading; the rest of the prototype is mostly interface.

1. **Split** each pen line into straight runs. If too little of a drawing follows the building's directions, or it turns gently all the way round, it isn't treated as straight lines.
2. **Direction:** compare each run with the world axes as seen at that spot, and assign the closest.
3. **Corners:** join ends that meet within one drawing. Never join separate drawings: two that merely touched on screen got fused.
4. **Shape:** solve the corners' relative depths so every run follows its axis. One unknown is left, the overall distance.
5. **Distance:** each corner near a visible model edge votes. Loose ends count most, because people start on something. Pin loose ends to the edges they touch and solve again.
6. **Other views:** lines already placed from another view count as edges too, and agreement between views helps choose. Weak agreement must be ignored, since it pulls good answers off.
7. **Fallback:** otherwise the drawing stands where its lowest point meets the ground.
8. **If nothing supports a position, say "not placed".** Never show ink at a guessed depth.

It took 7 to 9 ms per drawing against 1,936 model edges.

### Doesn't work yet

- Buildings that aren't square to the world axes. The directions should come from the model's own edges.
- Parallel views and shifted lenses. The prototype skips the first and ignores the second.
- Curved additions to a building, and square bases.
- Fragments. A roof corner in View 13 lands about 4 m off, because little of it was drawn.
- Heights of flat bases, which are close to a guess.

## 5. What to tell the agent

**Verified:** `schema/FORMAT.md` tells agents to "cast its rays into the model" first. For new objects that is the approach that failed. **Proposal:** replace it with the order that worked:

1. Read the words first, then look at every view with its ink.
2. Name the parts and say which strokes belong to which.
3. For each part, find the edges it starts from. Keep the faces the model already fixes.
4. Fit the remaining sizes to the ink, one view at a time.
5. Compare the views. If they disagree a lot, the reading is probably wrong.
6. Model it plainly. Don't add detail that wasn't drawn or said.
7. Lay the ink over the result, through the same cameras, and look.
8. Report what was added, what was left out, and what is unclear.

**Proposal:** the export also carries each drawing's computed position, how well supported it is, and which strokes it covers. It is labeled as computed. The strokes stay the source of truth.

## 6. Notes pinned to ink

**Decided:** text labels as pinned notes that sit with the ink.

Why they matter: "volume, roof, plinth" explained more than any shape reading did. One line in View 11 is still unexplained. It carries on the roof's edge 5.6 m into the hill, and a three-word note would have settled it.

**Proposal:**

- A note belongs to a canvas and a layer, like a stroke. It has a pin on the canvas and, usually, the strokes it is about.
- Its place in the model isn't stored. It follows from the strokes it is tied to. Where a pin has no strokes, it marks the surface under it.
- Making one is a tap near some ink and typing. The nearest drawing is tied to it, visibly, and can be changed.
- In camera mode, notes show at their place in the model, so words from different views gather around the same part.
- Notes say what a drawing is. The app never fills one in by itself.

```ts
interface Note {
  id: string;
  layer: string;
  author: string;
  time: string;
  text: string;
  /** Pin, in canvas pixels. */
  at: Vec2;
  /** The strokes it is about. Empty for a note on the view. */
  strokes: string[];
  /** When it was said, if it was dictated. */
  spoken: { start: string; end: string } | null;
}
```

### What it touches in the code

**Verified** against the code at this branch's base:

| Where | What |
|---|---|
| `src/core/model.ts` | `Canvas` gains `notes`. |
| `src/core/format.ts` | It rejects any version but its own. Notes need a new schema version **and** a way to open 0.1 projects. |
| `src/core/merge.ts` | Strokes are merged one by one, but the rest of a canvas is taken whole from the newer copy. Without its own rule, one reviewer's notes would vanish silently. |
| `src/core/edit.ts` | Partial erasing gives the leftover pieces new ids, so a note's `strokes` must be updated with them. |
| `src/core/export/*` | JSON, PDF and FDF annotations, SVG, PNG and DXF each need to carry text. |
| `schema/FORMAT.md` | Explain notes, and that they outrank any guess from the ink. |

## 7. Talking while drawing

The owner's note, as direction and not yet a commitment: an architect could dictate while drawing over the model. That is close to how a desk review of a physical model goes. Architects talk and sketch loosely at the same time to get ideas across, on layers of trace paper.

**Proposal**, building on section 6:

- **A session is a sheet of trace.** Pressing record starts a new `round` layer. Everything drawn and said until it stops belongs to it. Older sheets stay underneath.
- **Time ties words to ink.** A phrase is matched to the strokes drawn while it was said, and becomes a draft note on them. People say "this comes out to here" while drawing it, so the timing carries the meaning of "this".
- **Drafts stay drafts.** They look different until someone accepts or edits them. The original words are kept beside any edit.
- **Order is information.** The agent gets the session as one timeline of phrases and strokes, as well as the notes.

What is known:

- **Verified:** the app already has the timing. A stroke has a start time, and each point has milliseconds from that start.
- **Verified:** partial erasing breaks it. The leftover pieces restart at zero but keep the original start time (`restart` in `src/core/edit.ts`). Fix this before relying on timing.
- **Verified:** the design brief rules out cloud services, so speech has to be recognized on the machine. In browsers like Chrome, speech recognition sends audio to a server by default ([MDN](https://developer.mozilla.org/docs/Web/API/Web_Speech_API/Using_the_Web_Speech_API)). A [local option](https://developer.mozilla.org/docs/Web/API/SpeechRecognition/processLocally) exists but is experimental. Whether the app's Windows web view has it is **Open**.
- **Verified:** [whisper.cpp](https://github.com/ggml-org/whisper.cpp) is MIT and runs on Windows. [Whisper's](https://github.com/openai/whisper) weights are MIT too. Models listed as tiny, base and small are 75, 142 and 466 MiB. Its word timings are marked experimental.
- **Untested:** accuracy on architects' vocabulary, speed beside a live 3D view, and how closely words and strokes line up in time.

**Test this first, cheaply:** record one real desk review with audio and timed strokes. Transcribe it afterwards, tie phrases to strokes by time alone, and count how many are right. If time alone isn't enough, live dictation won't be either.

## 8. Changes to the design brief

This work moves three earlier positions. The spec should settle them on purpose.

| Design brief | Now |
|---|---|
| 5.6, Decided: the app doesn't collect the meaning of a sketch. | Notes do collect it, in the author's own words. The app still doesn't interpret. |
| 14, answer 6: don't name the model objects a sketch touches; an engine can deduce that. | Still not named. But the app now uses the model's edges to place ink, and could export which edges it used. |
| 6.5 and answer 5: no handwriting recognition in v1. | Unchanged. Typed and spoken notes make it less pressing. |

"No built-in AI calls" was only a proposal there. A local speech model would be the first recognizer in the app, so it needs a clear yes or no.

## 9. Open questions

1. What does the single line in View 11 that runs on into the hill mean?
2. Is a computed position only shown and exported, or also saved in the project?
3. Is a hand correction part of the drawing, or of one person's view of it?
4. Can a note cover strokes in several views, or does each view get its own?
5. Do notes have a review status of their own, or only the view's?
6. Is audio kept, and for how long? Recording a meeting needs everyone's consent.
7. Is dictation in the next version, or after notes have been used for a while?

## 10. Suggested order

1. **Notes**, typed. They help every agent at once and depend on none of the geometry.
2. **The agent's reading order** in `FORMAT.md`. It is only text.
3. **Placement of straight lines**, in `src/core`, with `guides.ts` for directions, `sharpEnds` in `src/scene/mesh.ts` for edges and `survey` in `src/scene/stage.ts` for depth. Take directions from the model, and handle parallel views and lens shift from the start.
4. **Testing on other input**: the chair example, a building at an angle, and several people's hands.
5. **The recorded desk review** of section 7, then a decision on dictation.

## 11. The fixtures

- `fixtures/sketches.json`: 13 views and 50 strokes. People, a statue on a pedestal, and the building extension.
- `fixtures/sitting-pair-first-take.json`: the same seated pair from three angles, 13 strokes. The hard case for matching people across views.
- `fixtures/expected.json`: what each set shows. It keeps apart what was stated, what was fitted and what is known.

They are raw captures and not yet in the project format. Points are `x, y, pressure` without times, so **they can't be used to test timing**. `check/check.mjs` holds the placement results steady; its tolerances on the extension describe today's behavior, not accuracy.
