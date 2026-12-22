/** Images and PDF pages as pictures. */

import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import type { Files } from "../core/format.ts";
import type { Sheet, Vec2 } from "../core/model.ts";

export const IMAGE_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  bmp: "image/bmp",
  avif: "image/avif",
};

const blob = (bytes: Uint8Array) => new Blob([bytes as Uint8Array<ArrayBuffer>]);

export const readImage = (bytes: Uint8Array): Promise<ImageBitmap> =>
  createImageBitmap(blob(bytes)).catch(() => {
    throw new Error("This image can't be read.");
  });

let pdfjs: Promise<typeof import("pdfjs-dist")> | null = null;

async function engine() {
  pdfjs ??= (async () => {
    const [lib, worker] = await Promise.all([
      import("pdfjs-dist"),
      import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
    ]);
    lib.GlobalWorkerOptions.workerSrc = worker.default;
    return lib;
  })();
  return pdfjs;
}

export async function openPdf(bytes: Uint8Array): Promise<PDFDocumentProxy> {
  const lib = await engine();
  const base = new URL("lib/pdf/", document.baseURI).href;
  return lib.getDocument({
    data: bytes.slice(), // pdf.js takes the buffer away.
    cMapUrl: `${base}cmaps/`,
    standardFontDataUrl: `${base}fonts/`,
    wasmUrl: `${base}wasm/`,
    iccUrl: `${base}icc/`,
    isEvalSupported: false,
  } as Parameters<typeof lib.getDocument>[0]).promise.catch((e: Error) => {
    throw new Error(e.name === "PasswordException" ? "This PDF needs a password to open." : "This PDF can't be read.");
  });
}

/** Page sizes in points, as displayed. */
export async function pdfPages(bytes: Uint8Array): Promise<Vec2[]> {
  const doc = await openPdf(bytes);
  const sizes: Vec2[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const v = (await doc.getPage(i)).getViewport({ scale: 1 });
    sizes.push([v.width, v.height]);
  }
  await doc.loadingTask.destroy();
  return sizes;
}

/** Part of a sheet, in its own pixels: x, y, width, height. */
export type Region = [number, number, number, number];

/** Draws sheets at whatever sharpness is asked for. */
export class SheetPainter {
  private images = new Map<string, Promise<ImageBitmap>>();
  private docs = new Map<string, Promise<PDFDocumentProxy>>();
  private assets: Files;

  constructor(assets: Files) {
    this.assets = assets;
  }

  private bytes(s: Sheet): Uint8Array {
    const b = s.file && this.assets.get(s.file);
    if (!b) throw new Error(`${s.name} is missing from the project.`);
    return b;
  }

  private page(s: Sheet): Promise<PDFPageProxy> {
    const file = s.file!;
    if (!this.docs.has(file)) this.docs.set(file, openPdf(this.bytes(s)));
    return this.docs.get(file)!.then((d) => d.getPage(s.page!));
  }

  image(s: Sheet): Promise<ImageBitmap> {
    if (!this.images.has(s.id)) this.images.set(s.id, readImage(this.bytes(s)));
    return this.images.get(s.id)!;
  }

  /** A region of the sheet, `scale` canvas pixels to one of the sheet's. */
  async paint(s: Sheet, region: Region, scale: number): Promise<HTMLCanvasElement> {
    const [x, y, w, h] = region;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (s.kind === "image") {
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(await this.image(s), x, y, w, h, 0, 0, canvas.width, canvas.height);
    } else if (s.kind === "pdf") {
      const page = await this.page(s);
      const viewport = page.getViewport({ scale, offsetX: -x * scale, offsetY: -y * scale });
      await page.render({ canvas, canvasContext: ctx, viewport }).promise;
    }
    return canvas;
  }

  dispose() {
    for (const d of this.docs.values()) void d.then((x) => x.loadingTask.destroy()).catch(() => {});
    for (const i of this.images.values()) void i.then((x) => x.close()).catch(() => {});
  }
}
