# Spike: sketch to space

Can the app show where 2D sketches land in a 3D model, and can a modeling agent build from them? Yes to both, within limits. **[BRIEF.md](BRIEF.md)** has the findings, the decisions and what is still open. It is the input for a spec.

Everything here is throwaway. Nothing outside this folder imports it, and the app is unchanged.

| Folder | |
|---|---|
| `prototype` | The working page. Plain JavaScript, written to learn from and not to keep. |
| `fixtures` | Sketches drawn by hand over `examples/library.markup`, and what they were meant to show. |
| `check` | Runs the placement code on the fixtures and compares it with known and fitted positions. |
| `modeling` | How the building extension was measured and modeled. |

## Run it

From the root of the repository, after `npm install`:

```
npm run dev
```

Then open `/spike/sketch-to-space/prototype/index.html` on the address it prints. The page starts with the captured sketches and keeps what you draw in the browser. To start over, clear the site's storage.

```
node spike/sketch-to-space/check/check.mjs         # about 3 seconds, no browser
python spike/sketch-to-space/modeling/fit.py       # needs numpy and scipy
git apply spike/sketch-to-space/modeling/library-extension.patch    # adds the modeled extension to examples/make/library.ts
```

`prototype/model.json` is the library example packed for the page. `added.json` holds the modeled extension. The scripts that packed them are not included.
