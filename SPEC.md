# Spec

What Markup will do and doesn't yet. Each section describes one piece of design in the present tense, as if built, and names the plan that builds it. The PR that builds a section moves it into [`docs/`](docs/README.md) and deletes it here.

## Fixes from the review of sketches in space

*Plan: [#5](https://github.com/bardic-inspiration/markup/issues/5).*

[The review of the build](https://github.com/bardic-inspiration/markup/pull/35#issuecomment-8049347733) found eight things to put right. These sections settle them on the build's integration branch, before it merges.

A decision marked `Why:` was the agent's call unless it names the owner, and can be reversed.

### Placement that keeps up with many views

*Built by [#37](https://github.com/bardic-inspiration/markup/issues/37).*

`settle` gives the same places as it does today, several times faster, so that a project of twenty views doesn't stop the pen.

It compares every line with every line of the other views, on the main thread, after each stroke and twice for each step of a drag. Measured on copies of the extension sketch, two drawings to a view:

| Views | Drawings | `settle` today | With the first change below |
|---|---|---|---|
| 3 | 6 | 16 ms | 6 ms |
| 12 | 24 | 482 ms | 94 ms |
| 24 | 48 | 2,255 ms | 326 ms |

Four fifths of that is `agreement` in `src/core/place/index.ts`. Two changes:

- **`agreement` allocates nothing for each pair of lines.** It works on plain numbers: the direction picks which two coordinates to compare, and a line already farther aside than the best one is skipped. In a trial, every number of the result stayed the same to 1e-15.
- **A drag settles once per step.** What the views say without any distance set by hand doesn't change while a drawing is dragged, so it is kept:

```ts
/** What the canvases say together, with no distance set by hand. */
export interface Alone {
  places: Map<string, Place>;
  forms: Map<Drawing, Form>;
}
export function alone(p: Project, readings: Reading[]): Alone;
/** `known` is what `alone` gave for the same readings and layers. Left out, it is worked out. */
export function settle(p: Project, readings: Reading[], known?: Alone): Map<string, Place>;
```

`Places` in `keep.ts` keeps an `Alone` until a reading, or the id, kind or group of a layer, changes. A slide doesn't change it. `step` and `tried` both pass it on.

The time still grows with the square of the number of lines. `docs/placement.md` says so, with measured times for 3, 12 and 24 views.

`Why` not a worker: this is enough for the sizes measured, and a worker needs its own copy of every reading.

Three rules of placement get the test they lack: a parallel view leaves out directions within 6° of its axis, a canvas is read again when its size changes, and a line loses the support of a line that has moved since it was put there.

- **Not changing:** what is placed, where, and with what support. `read`, and the order of work in `App.locate`.
- **Makes false:** `docs/placement.md`, "three canvases take a few milliseconds to settle". The comment "Settling is quick" in `src/app.ts`.

### A time each for layer and drawing

*Built by [#38](https://github.com/bardic-inspiration/markup/issues/38).*

A stroke or note says separately when its layer and when its drawing last changed, so that one person's change of layer and another's split or join both hold.

```ts
export interface Changed {
  /** Where it is: a stroke's `points`, a note's `at`. */
  place?: string;
  /** Its `layer`. */
  layer?: string;
  /** Its `drawing`. */
  drawing?: string;
  /** What a note says: its `text`. */
  words?: string;
}
```

`layer` and `drawing` take the place of `group`. Everything that `group` decides goes to one of them:

| Rule | Looks at |
|---|---|
| Which layer all of a drawing goes on (`together`) | `layer` |
| Ink moved to a layer that the other copy deleted stays where that copy had it (`latest`) | `layer` |
| Whether a distance still holds for the strokes left in a drawing (`own`) | `drawing` |

- **What now holds:** a drawing put on another layer keeps that layer when the other copy later splits or joins it, and a split holds when the other copy later puts the whole drawing on another layer.
- **A join and a change of layer:** when one copy joins two drawings and the other puts one of them on another layer, all of the joined drawing goes on that layer. `Why:` a drawing is always on one layer, and a layer somebody chose beats one nobody touched.
- **Moving part of a drawing to another layer** still splits it off, so it changes both.

The format stays 0.2. The owner agreed to change it, because 0.2 hasn't shipped. A `group` time, which only development builds wrote, is ignored.

Some tests in `tests/project.test.ts` and `tests/changes.test.ts` move a stroke to another layer to take it out of a join. That no longer does so. They split it off instead, and still check what they checked.

- **Not changing:** `place` and `words`, when times are written, and what happens when neither copy has the later time.
- **Makes false:** in `README.md`, "which drawing and layer it belongs to" as one thing. In `docs/design-brief.md` section 16, "what it is part of (drawing and layer)". In `schema/FORMAT.md` and its copies in the examples, and in the schema, `group`.

### Notes that follow a join

*Built by [#39](https://github.com/bardic-inspiration/markup/issues/39).*

A note goes along when the other copy joins its drawing to another, as a distance does.

After a merge, some notes name a drawing with no ink left. For each, look at the copies that had ink in that drawing. When all that is left of one copy's strokes there is in one other drawing, and that copy had this other drawing too, the note is about that one, and on its layer. Otherwise the note stays as it is, and reads as one about the view.

- `Why` only a drawing that the copy had too: one that is new to it was split off by the other person, and words shouldn't move onto part of what they were about. `own` has the same rule for distances. A trial without it gave results that depended on the order of merging.
- The pieces of a line that was rubbed out count as that line, as they do elsewhere in a merge.
- Following is part of the merge, not a change that somebody made, so it writes no time.
- **Not changing:** a note whose drawing was deleted, or went to several drawings, keeps its words and reads as one about the view.
- **Makes false:** nothing. `docs/design-brief.md` section 16 says that a join takes "all their notes" and survives a merge, and this makes it true. The section gains the rule.

### One name for a drawing in copies from 0.1

*Built by [#40](https://github.com/bardic-inspiration/markup/issues/40).*

Two copies of a 0.1 project can name one drawing differently. It is named after its first stroke when the copy is opened, and that stroke may have been rubbed out in one of them. A merge treats the two names as one, so notes and distances keep their drawing.

Before anything else in a view is merged: where both copies have a stroke, on the same layer, with a different `drawing` and no `changed.drawing` on either side, those two drawings are one. It takes the id of the one begun first in either copy, or the lower id when they began together. It has the strokes and notes of both and the latest slide, as after a join, and nothing gets a time.

- `Why` only on the same layer: in 0.1, moving a stroke to another layer put it in another drawing without leaving a time. Treating those as one would undo the move.
One test in `tests/project.test.ts` merges a join that has no times, which only development builds wrote. The rule reads it the same way: one drawing, with the distance on it.

- **Not changing:** `assignDrawings`, and drawings that somebody split or joined, which have times.
- **Makes false:** `docs/design-brief.md` section 16, "two copies of a 0.1 project get the same drawings when each is opened". They do only when they hold the same ink.

### The rest of a line comes from the later copy

*Built by [#41](https://github.com/bardic-inspiration/markup/issues/41).*

What a merge has no time for (a stroke's color, width and linetype, a note's size) comes from the copy saved later, as it did before parts had times. The app can't change these on ink that is there, but a script or an agent that edits the files can. `Merged.changed` counts a stroke or note that differs in any field but `changed`, so the message mentions it.

Two statements in the docs are put right with it:

- **Rubbing out part of a line that the other copy deleted** leaves the pieces. Neither copy has the line any more, so nothing shows that they came from it. `README.md` says that "deletions on either side are kept", and gains the exception, as `docs/design-brief.md` section 16 does.
- **Why notes aren't in Review PDF and FDF.** The brief gives appearance streams as the reason for annotations, but the PDF export already writes a text annotation without one, for the review status. What holds is that nobody has tried notes in Revu, and that the owner asked for lean integrations.

`Why` notes stay out all the same: this corrects a reason, not the decision.

## Open questions

Nothing is built on these. The first two are about [placing drawings in the model](docs/placement.md), which began as a spike: its brief, prototype and fixtures are at [commit `67c2925`](https://github.com/bardic-inspiration/markup/tree/67c2925/spike/sketch-to-space).

- **What does the last line in View 11 mean?** In the spike's fixtures it carries the roof's edge 5.6 m on into the hill. Only the person who drew it knows. The tests leave it out.
- **Does placement hold for other hands and models?** The tests cover a turned, a scaled and a shifted library, which are still one person's sketches of one building. New sketches go in `tests/fixtures/sketches/` as they come.

## Not in this version

Settled as "not now", to keep the integrations few and easy to test. The docs already claim no more than is true.

- **Dictation while drawing.** It needs a speech recognizer on the machine, consent for recordings, and first a recorded desk review to show that timing alone ties words to lines. Notes come first, and carry no field for it.
- **The review PDF in Bluebeam Revu.** The docs claim standard PDF annotations, not Revu compatibility.
- **Unity and Unreal.** The [connector protocol](connectors/PROTOCOL.md) says no real host has tested them.
- **Level rings and round bases** in low views, wings at another angle, and curves on a building.
- **Another name.** It stays "Markup".
