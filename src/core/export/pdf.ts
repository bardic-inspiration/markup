/**
 * PDF, two ways: ink drawn into the page for print, or ink as annotations that review
 * software can list, reply to and edit. Pages that came from a PDF stay the original
 * vector pages; everything else is an image of the view.
 */

import { PDFDict, PDFDocument, PDFHexString, PDFName, type PDFPage, type PDFRef } from "pdf-lib";
import type { Files } from "../format.ts";
import { type Canvas, isSheet, type Layer, type Project, type Sheet, type Vec2 } from "../model.ts";
import {
  annotation,
  type Dict,
  type DictValue,
  inkOperators,
  type Markup,
  markups,
  type Matrix,
  reviewState,
  Text,
} from "./annotations.ts";
import { inkOf, type Selection, slug, type Variant } from "./select.ts";

/** Canvas pixels to page space, for a page as displayed: cropped and rotated. */
export function pageMatrix(crop: { x: number; y: number; width: number; height: number }, angle: number, size: Vec2): Matrix {
  const { x, y, width: w, height: h } = crop;
  const turn = ((angle % 360) + 360) % 360;
  const k = (turn % 180 ? h : w) / size[0];
  switch (turn) {
    case 90:
      return [0, k, k, 0, x, y];
    case 180:
      return [-k, 0, 0, k, x + w, y];
    case 270:
      return [0, -k, -k, 0, x + w, y + h];
    default:
      return [k, 0, 0, -k, x, y + h];
  }
}

export const pdfSheet = (p: Project, c: Canvas): Sheet | null => {
  const b = p.bases.find((x) => x.id === c.base);
  return b && isSheet(b) && b.kind === "pdf" ? b : null;
};

/** Points per canvas pixel for pages made from images: 96 pixels to the inch. */
const PX = 0.75;

type Mode = "flat" | "review";

export async function toPdf(
  p: Project,
  assets: Files,
  sel: Selection,
  mode: Mode,
  basePng: (c: Canvas) => Promise<Uint8Array>,
): Promise<{ bytes: Uint8Array; warnings: string[] }> {
  const doc = await PDFDocument.create();
  doc.setTitle(p.name);
  doc.setCreator("Markup");
  doc.setProducer("Markup");
  const warnings: string[] = [];
  const groups = new LayerGroups(doc);

  const sources = new Map<string, PDFDocument | null>();
  const source = async (file: string) => {
    if (!sources.has(file)) {
      sources.set(
        file,
        await PDFDocument.load(assets.get(file)!, { updateMetadata: false }).catch(() => {
          warnings.push(`${file.slice(6)} is protected, so its pages are included as images.`);
          return null;
        }),
      );
    }
    return sources.get(file)!;
  };

  for (const c of sel.canvases) {
    for (const v of sel.variants) {
      const sheet = pdfSheet(p, c);
      const from = sheet && (await source(sheet.file!));
      let page: PDFPage;
      let m: Matrix;
      if (from) {
        [page] = await doc.copyPages(from, [sheet.page! - 1]);
        doc.addPage(page);
        m = pageMatrix(page.getCropBox(), page.getRotation().angle, c.size);
      } else {
        const [w, h] = [c.size[0] * PX, c.size[1] * PX];
        page = doc.addPage([w, h]);
        page.drawImage(await doc.embedPng(await basePng(c)), { x: 0, y: 0, width: w, height: h });
        m = [PX, 0, 0, -PX, 0, h];
      }
      if (mode === "flat") drawInk(doc, page, p, c, v, m, groups);
      else for (const mk of markups(p, c, v)) addMarkup(doc, page, mk, c, m, groups);
    }
  }
  groups.finish(sel.layers);
  return { bytes: await doc.save(), warnings };
}

/** Our layers as PDF layers, switchable in viewers that have them. */
class LayerGroups {
  private refs = new Map<string, PDFRef>();
  private doc: PDFDocument;
  constructor(doc: PDFDocument) {
    this.doc = doc;
  }

  ref(l: Layer): PDFRef {
    let r = this.refs.get(l.id);
    if (!r) {
      r = this.doc.context.register(this.doc.context.obj({ Type: "OCG", Name: PDFHexString.fromText(l.name) }));
      this.refs.set(l.id, r);
    }
    return r;
  }

  finish(layers: Layer[]) {
    const all = layers.filter((l) => this.refs.has(l.id)).map((l) => this.refs.get(l.id)!);
    if (!all.length) return;
    const { context, catalog } = this.doc;
    catalog.set(
      PDFName.of("OCProperties"),
      context.obj({ OCGs: all, D: { Name: PDFHexString.fromText("Layers"), Order: all, ON: all } }),
    );
  }
}

function drawInk(doc: PDFDocument, page: PDFPage, p: Project, c: Canvas, v: Variant, m: Matrix, groups: LayerGroups) {
  const { context } = doc;
  const { node } = page;
  // Close off whatever graphics state the original page left open.
  node.normalize();
  node.wrapContentStreams(context.register(context.stream("q\n")), context.register(context.stream("\nQ\n")));

  const resources = node.normalizedEntries().Resources;
  const key = PDFName.of("Properties");
  const properties = resources.lookupMaybe(key, PDFDict) ?? context.obj({});
  resources.set(key, properties);
  const ink = inkOf(p, c, v);
  let ops = "";
  for (const l of v.layers) {
    const strokes = ink.filter((s) => s.layer === l.id);
    if (!strokes.length) continue;
    const name = `Markup${slug(l.id).replace(/-/g, "")}`;
    properties.set(PDFName.of(name), groups.ref(l));
    ops += `/OC /${name} BDC\n${inkOperators(strokes, m)}EMC\n`;
  }
  if (ops) node.addContentStream(context.register(context.flateStream(ops)));
}

function addMarkup(doc: PDFDocument, page: PDFPage, mk: Markup, c: Canvas, m: Matrix, groups: LayerGroups) {
  const { context } = doc;
  const dict = annotation(mk, c, m);
  // The appearance shows the real ink. The dictionary's single width is what editors fall back to.
  const look = context.register(
    context.flateStream(inkOperators(mk.strokes, m), {
      Type: "XObject",
      Subtype: "Form",
      BBox: dict.Rect as number[],
      Resources: {},
    }),
  );
  const node = context.obj(literal(dict) as Record<string, never>);
  node.set(PDFName.of("AP"), context.obj({ N: look }));
  node.set(PDFName.of("OC"), groups.ref(mk.layer));
  node.set(PDFName.of("P"), page.ref);
  const ref = context.register(node);
  page.node.addAnnot(ref);

  const state = reviewState(c);
  if (!state) return;
  const reply = context.obj(
    literal({
      Type: "/Annot",
      Subtype: "/Text",
      Rect: dict.Rect,
      NM: new Text(`${mk.strokes[0].id}-status`),
      T: new Text(c.review.by ?? ""),
      Contents: new Text(`${state} set by ${c.review.by || "reviewer"}`),
      M: new Text(`D:${(c.review.at ?? c.created).replace(/\D/g, "").slice(0, 14)}Z`),
      F: 30,
      State: new Text(state),
      StateModel: new Text("Review"),
    }) as Record<string, never>,
  );
  reply.set(PDFName.of("IRT"), ref);
  page.node.addAnnot(context.register(reply));
}

/** Plain values to the ones pdf-lib takes. */
function literal(v: DictValue): unknown {
  if (v instanceof Text) return PDFHexString.fromText(v.value);
  if (Array.isArray(v)) return v.map(literal);
  if (typeof v === "string") return PDFName.of(v.slice(1));
  if (typeof v === "object") return Object.fromEntries(Object.entries(v as Dict).map(([k, x]) => [k, literal(x)]));
  return v;
}
