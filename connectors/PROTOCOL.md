# Connector protocol 1

A connector lives inside a host (Blender, Rhino, a game) and tells Markup where the host's camera is. It can also send the model and run exports.

## Connection

Markup listens on the loopback address only, on a port that changes each time it starts. On start it writes `~/.markup/bridge.json` (on Windows, `%USERPROFILE%\.markup\bridge.json`), and removes it on exit:

```json
{ "protocol": 1, "port": 53187, "token": "…", "pid": 4121 }
```

Open a TCP connection to `127.0.0.1:<port>`. Messages both ways are JSON objects, one per line, UTF-8, ending in `\n`. A line can be up to 1 MB.

The first line has to be a `hello` with the token, within five seconds. Anything else closes the connection.

Give a message an `id` to match its answer: `{"id": 7, "ok": true, "result": …}` or `{"id": 7, "ok": false, "error": "…"}`. Poses are answered only when something is wrong with them.

## Messages

### hello

```json
{
  "type": "hello",
  "token": "…",
  "source": "Blender",
  "convention": { "up": "Z", "handedness": "right", "scale": 1 }
}
```

`source` is shown to people. Leave it out for a tool that only sends commands. `convention` describes the host's world, so the connector never converts anything itself. `scale` is meters per host unit.

| Host | up | handedness | scale |
|---|---|---|---|
| Blender | Z | right | 1 |
| Rhino | Z | right | from the document's units |
| Unity | Y | left | 1 |
| Unreal | Z | left | 0.01 |

Left-handed hosts are mirrored the way their own glTF exporters do it, so an exported model and a streamed camera line up. Unity and Unreal haven't been tested against a real host yet.

### pose

Send one whenever the camera changes, and nothing while it is still.

```json
{
  "type": "pose",
  "position": [12.4, -30.1, 1.7],
  "forward": [-0.08, 0.99, 0.08],
  "up": [0, 0, 1],
  "projection": "perspective",
  "fov_deg": 50,
  "aspect": 1.6,
  "shift": [0, 0],
  "distance": 30,
  "scene": "Courtyard",
  "tag": "checkpoint-4",
  "raw": {}
}
```

- Everything is in the host's own coordinates and units.
- `fov_deg` is vertical. A `parallel` pose has `height`, the visible height in host units, instead.
- `aspect` is the viewport's width over its height.
- `shift` (optional) is the offset of the picture's center from the view axis, in half-widths and half-heights. From an OpenGL projection matrix `P` (row, column): `[P02, P12]` in perspective, `[-P03, -P13]` in parallel.
- `distance` (optional) is how far away the host's orbit center is.
- `scene` and `tag` (optional) name the level, scene or checkpoint. They are stored with each canvas.
- `raw` (optional) is anything that describes the host camera exactly. It is stored untouched beside the normalized pose.

### model

```json
{ "type": "model", "id": 1, "path": "C:\\Temp\\courtyard.glb", "name": "courtyard" }
```

Markup copies the file into the project and shows it. Sending the same `name` again replaces the earlier version. The file can be deleted once the answer arrives.

### command

The same commands as the command line. Without `project`, they apply to the project that is open.

```json
{ "type": "command", "id": 2, "command": { "name": "export", "formats": ["json", "png"], "out": "C:\\work\\markups" } }
```

The result has `lines` (the files written) and `warnings`. Optional: `views` and `layers`, lists of names or ids.
