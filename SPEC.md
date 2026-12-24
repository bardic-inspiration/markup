# Spec

What Markup will do and doesn't yet. Each section describes one piece of design in the present tense, as if built, and names the plan that builds it. The PR that builds a section moves it into [`docs/`](docs/README.md) and deletes it here.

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
