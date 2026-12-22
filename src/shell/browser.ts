/** A plain browser tab: files are picked and downloaded, and there are no connectors. For development. */

import { readZip, zip } from "../core/format.ts";
import type { Opened, Picked, Shell } from "./shell.ts";

const picked = (f: File): Opened => ({
  file: { name: f.name, path: null, bytes: async () => new Uint8Array(await f.arrayBuffer()) } satisfies Picked,
});

function download(name: string, bytes: Uint8Array) {
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>]));
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const never = (): never => {
  throw new Error("This needs the desktop app.");
};

export const browserShell = (): Shell => ({
  files: false,
  bridge: null,
  configPath: "",
  launch: async () => ({ args: [], headless: false }),
  finish: async () => {},
  setTitle: (title) => {
    document.title = title;
  },
  pickFiles: (extensions) =>
    new Promise((done) => {
      const input = document.createElement("input");
      input.type = "file";
      input.multiple = true;
      input.accept = extensions.map((e) => `.${e}`).join(",");
      input.addEventListener("change", () => done(Array.from(input.files ?? [], picked)));
      input.addEventListener("cancel", () => done([]));
      input.click();
    }),
  pickFolder: async () => null,
  pickSave: async (name) => `${name}.markup.zip`,
  onDrop(fn, hover) {
    addEventListener("dragover", (e) => {
      e.preventDefault();
      hover(true);
    });
    addEventListener("dragleave", () => hover(false));
    addEventListener("drop", (e) => {
      e.preventDefault();
      hover(false);
      fn(Array.from(e.dataTransfer?.files ?? [], picked));
    });
  },
  // A tab can't wait for our own dialog, so the browser asks.
  onClose: (unsaved) => addEventListener("beforeunload", (e) => unsaved() && e.preventDefault()),
  openPath: never,
  readProject: async (path) => readZip(new Uint8Array(await (await fetch(path)).arrayBuffer())),
  saveProject: async (path, files) => download(path, zip(files)),
  async writeFiles(_folder, name, files) {
    if (files.size === 1) for (const [k, v] of files) download(k, v);
    else download(`${name}.zip`, zip(files));
    return [...files.keys()];
  },
  readConfig: async () => localStorage.getItem("markup"),
  writeConfig: async (text) => localStorage.setItem("markup", text),
  readText: async () => null,
});
