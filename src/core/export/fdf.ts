/** FDF: only the annotations, to import onto the original PDF. One file per PDF. */

import { PDFDocument, PDFHexString } from "pdf-lib";
import type { Files } from "../format.ts";
import type { Canvas, Project } from "../model.ts";
import { annotation, type DictValue, markups, Text } from "./annotations.ts";
import { pageMatrix, pdfSheet } from "./pdf.ts";
import { type Selection, slug, withSuffix } from "./select.ts";

function write(v: DictValue): string {
  if (v instanceof Text) return PDFHexString.fromText(v.value).toString();
  if (Array.isArray(v)) return `[${v.map(write).join(" ")}]`;
  if (typeof v === "object") return `<<${Object.entries(v).map(([k, x]) => `/${k} ${write(x)}`).join(" ")}>>`;
  return String(v);
}

export async function toFdf(p: Project, assets: Files, sel: Selection): Promise<{ files: Files; warnings: string[] }> {
  const files: Files = new Map();
  const warnings: string[] = [];
  const byFile = new Map<string, Canvas[]>();
  for (const c of sel.canvases) {
    const sheet = pdfSheet(p, c);
    if (sheet) byFile.set(sheet.file!, [...(byFile.get(sheet.file!) ?? []), c]);
  }
  if (!byFile.size) warnings.push("FDF holds markups on PDF pages, and none of these views are PDF pages.");

  for (const [file, canvases] of byFile) {
    const doc = await PDFDocument.load(assets.get(file)!, { updateMetadata: false }).catch(() => null);
    if (!doc) {
      warnings.push(`${file.slice(6)} is protected, so there is no FDF for it.`);
      continue;
    }
    const original = pdfSheet(p, canvases[0])!.name.replace(/ p\d+$/, "");
    for (const v of sel.variants) {
      const rows = canvases.flatMap((c) => {
        const index = pdfSheet(p, c)!.page! - 1;
        const page = doc.getPage(index);
        const m = pageMatrix(page.getCropBox(), page.getRotation().angle, c.size);
        return markups(p, c, v).map((mk) => write({ ...annotation(mk, c, m), Page: index }));
      });
      const body = [
        "%FDF-1.4",
        "1 0 obj",
        `<</FDF <</F ${write(new Text(`${original}.pdf`))} /Annots [`,
        ...rows,
        "]>>>>",
        "endobj",
        "trailer",
        "<</Root 1 0 R>>",
        "%%EOF",
        "",
      ].join("\n");
      files.set(`${withSuffix(slug(original), v)}.fdf`, new TextEncoder().encode(body));
    }
  }
  return { files, warnings };
}
