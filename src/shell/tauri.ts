/** The desktop shell. */

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open, save } from "@tauri-apps/plugin-dialog";
import { isZip } from "../core/commands.ts";
import { type Files, readProject, readZip, zip } from "../core/format.ts";
import type { Launch, Opened, Shell } from "./shell.ts";

const read = async (path: string) => new Uint8Array(await invoke<ArrayBuffer>("read_file", { path }));
const write = (path: string, bytes: Uint8Array) =>
  invoke("write_file", bytes, { headers: { "x-path": encodeURIComponent(path) } });

/** Windows takes forward slashes too, but paths shown to people should look native. */
const separator = navigator.userAgent.includes("Windows") ? "\\" : "/";
const join = (...parts: string[]) =>
  parts
    .map((p, i) => (i < parts.length - 1 ? p.replace(/[/\\]+$/, "") : p))
    .join(separator)
    .replaceAll("/", separator);
const baseName = (path: string) => path.split(/[/\\]/).filter(Boolean).at(-1) ?? path;
const parent = (path: string) => path.replace(/[/\\][^/\\]+[/\\]?$/, "");

const same = (a: Uint8Array | undefined, b: Uint8Array) =>
  a === b || (!!a && a.length === b.length && a.every((v, i) => v === b[i]));

export async function tauriShell(): Promise<Shell> {
  const home = await invoke<string | null>("home");
  const configPath = home ? join(home, "config.json") : "";
  /** What each open project folder holds, so saving writes only what changed. */
  const written = new Map<string, Files>();

  const openPath = async (path: string): Promise<Opened> => {
    const kind = await invoke<string>("kind_of", { path });
    if (kind === "none") throw new Error(`There is nothing at ${path}.`);
    if (kind === "folder") return { project: path };
    if (baseName(path) === "project.json") return { project: parent(path) || "." };
    return { file: { name: baseName(path), path, bytes: () => read(path) } };
  };

  return {
    files: true,
    configPath,
    bridge: {
      async listen(onLine) {
        await listen<{ peer: number; text: string | null }>("bridge", (e) => onLine(e.payload.peer, e.payload.text));
        await invoke("bridge_start");
      },
      send: (peer, text) => void invoke("bridge_send", { peer, text }),
    },

    launch: () => invoke<Launch>("launch"),
    finish: (code, out, err) => invoke("finish", { code, out, err }),
    setTitle: (title) => void getCurrentWindow().setTitle(title),

    async pickFiles(extensions) {
      const found = await open({ multiple: true, filters: [{ name: "Drawings, models and projects", extensions }] });
      return Promise.all((found ?? []).map(openPath));
    },
    pickFolder: (title) => open({ directory: true, title }),
    async pickSave(name, single) {
      const extension = single ? "zip" : "markup";
      const path = await save({
        defaultPath: single ? `${name}.markup.zip` : `${name}.markup`,
        filters: [{ name: single ? "Project in one file" : "Project folder", extensions: [extension] }],
      });
      return path && !path.toLowerCase().endsWith(`.${extension}`) ? `${path}.${extension}` : path;
    },
    onDrop(fn, hover) {
      void getCurrentWebview().onDragDropEvent(async ({ payload }) => {
        hover(payload.type === "enter" || payload.type === "over");
        if (payload.type === "drop") fn(await Promise.all(payload.paths.map(openPath)));
      });
    },
    onClose(unsaved, ask) {
      const w = getCurrentWindow();
      void w.onCloseRequested(async (e) => {
        e.preventDefault();
        if (!unsaved() || (await ask())) await w.destroy();
      });
    },

    openPath,
    async readProject(path) {
      if ((await invoke<string>("kind_of", { path })) !== "folder") return readZip(await read(path));
      const files: Files = new Map();
      const bundle = await readProject(async (p) => {
        const bytes = await read(join(path, p));
        files.set(p, bytes);
        return bytes;
      });
      written.set(path, files);
      return bundle;
    },
    async saveProject(path, files) {
      if (isZip(path)) {
        await write(path, zip(files));
        return;
      }
      const before = written.get(path);
      for (const [name, bytes] of files) if (!same(before?.get(name), bytes)) await write(join(path, name), bytes);
      // Clear out canvases that no longer exist. Nothing outside canvases/ is ever removed.
      for (const name of await invoke<string[]>("list_files", { path })) {
        if (/^canvases\/[^/]+\.(json|png)$/.test(name) && !files.has(name)) {
          await invoke("remove_file", { path: join(path, name) });
        }
      }
      written.set(path, new Map(files));
    },
    async writeFiles(folder, _name, files) {
      const paths: string[] = [];
      for (const [name, bytes] of files) {
        const path = join(folder!, name);
        await write(path, bytes);
        paths.push(path);
      }
      return paths;
    },

    readConfig: async () => (configPath ? readText(configPath) : null),
    writeConfig: async (text) => {
      if (configPath) await write(configPath, new TextEncoder().encode(text));
    },
    readText,
  };
}

async function readText(path: string): Promise<string | null> {
  return read(path).then((b) => new TextDecoder().decode(b), () => null);
}
