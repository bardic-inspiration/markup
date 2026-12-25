// Checks a folder of exports made from examples/library.markup by the built app.
//   node tests/check-exports.mjs <folder>
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";

const folder = process.argv[2];
const read = (name) => readFileSync(join(folder, name));
const must = (ok, message) => {
  if (!ok) throw new Error(message);
};

/** Shares of dark and mid-gray pixels in an 8-bit RGBA or RGB PNG, to tell a real picture from an empty one. */
function tones(name) {
  const png = read(name);
  const [width, height, depth, type] = [png.readUInt32BE(16), png.readUInt32BE(20), png[24], png[25]];
  must(depth === 8 && (type === 6 || type === 2), `${name}: unexpected PNG type`);
  const data = [];
  for (let at = 8; at < png.length; ) {
    const n = png.readUInt32BE(at);
    if (png.toString("latin1", at + 4, at + 8) === "IDAT") data.push(png.subarray(at + 8, at + 8 + n));
    at += n + 12;
  }
  const raw = inflateSync(Buffer.concat(data));
  const size = type === 6 ? 4 : 3;
  const row = width * size;
  let above = new Uint8Array(row);
  const count = { gray: 0, red: 0 };
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (row + 1)];
    const line = Uint8Array.from(raw.subarray(y * (row + 1) + 1, (y + 1) * (row + 1)));
    for (let x = 0; x < row; x++) {
      const [a, b, c] = [x >= size ? line[x - size] : 0, above[x], x >= size ? above[x - size] : 0];
      const p = a + b - c;
      const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
      const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      line[x] += [0, a, b, (a + b) >> 1, paeth][filter];
    }
    for (let x = 0; x < row; x += size) {
      const [r, g, b] = [line[x], line[x + 1], line[x + 2]];
      if (r > 150 && g < 70 && b < 90) count.red++;
      else if (Math.abs(r - g) < 6 && r > 120 && r < 245) count.gray++;
    }
    above = line;
  }
  return { gray: count.gray / (width * height), red: count.red / (width * height), size: [width, height] };
}

const view = tones("courtyard-approach.png");
must(view.size.join() === "3200,2000", `view is ${view.size}`);
must(view.gray > 0.1, `the model is missing from the picture (${view.gray})`);
must(view.red > 0.001, `the ink is missing from the picture (${view.red})`);
const base = tones("images/courtyard-approach.base.png");
must(base.gray > 0.1 && base.red === 0, "the base picture should have the model and no ink");

const index = JSON.parse(read("markup.json"));
must(index.schema === "markup/0.2" && index.views.length === 3 && index.markups.length === 3, "markup.json is incomplete");
const typed = index.markups.flatMap((m) => m.views.flatMap((v) => v.notes));
must(typed.length === 3 && typed.every((n) => n.text), `markup.json should list three notes (${typed.length})`);
const drawings = index.views.flatMap((v) => v.drawings);
const placed = drawings.filter((d) => d.computed);
must(placed.length > 0, `markup.json should place some of its ${drawings.length} drawings`);
for (const v of index.views) for (const f of [v.base_image, v.strokes, ...v.images.flatMap((i) => [i.image, i.ink])]) statSync(join(folder, f));
for (const f of ["courtyard-library.pdf", "courtyard-library.review.pdf"]) must(read(f).toString("latin1", 0, 5) === "%PDF-", `${f} is not a PDF`);
must(read("site-plan.dxf").toString().trimEnd().endsWith("EOF"), "the DXF is cut off");
console.log("Exports are complete.", { view, base, drawings: drawings.length, placed: placed.map((d) => d.computed.how) });
