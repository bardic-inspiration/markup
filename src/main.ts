import "@fontsource/zen-kaku-gothic-new/latin-300.css";
import "@fontsource/zen-kaku-gothic-new/latin-400.css";
import "@fontsource/zen-kaku-gothic-new/latin-500.css";
import "@fontsource/zen-kaku-gothic-new/latin-ext-400.css";
import "./ui/style.css";

import { isTauri } from "@tauri-apps/api/core";
import { App, rasterOf } from "./app.ts";
import { Input } from "./canvas/input.ts";
import { View } from "./canvas/view.ts";
import { type Host, parseArgs, run } from "./core/commands.ts";
import { projectFiles } from "./core/format.ts";
import { Stage } from "./scene/stage.ts";
import { browserShell } from "./shell/browser.ts";
import type { Shell } from "./shell/shell.ts";
import { tauriShell } from "./shell/tauri.ts";
import { bindKeys } from "./ui/keys.ts";
import { Ui } from "./ui/ui.ts";

declare const __VERSION__: string;

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** `markup export …`: run one command with the window hidden, print, and quit. */
async function headless(shell: Shell, args: string[]) {
  // A hidden window gets no animation frames, and pdf.js waits for them.
  window.requestAnimationFrame = (fn) => window.setTimeout(() => fn(performance.now()), 0);
  window.cancelAnimationFrame = (id) => clearTimeout(id);
  const problems: string[] = [];
  const host: Host = {
    version: __VERSION__,
    open: (path) => shell.readProject(path),
    current: () => null,
    save: (path, b) => shell.saveProject(path, new Map([...projectFiles(b.project), ...b.assets])),
    write: (folder, files) => shell.writeFiles(folder, "", files),
    raster: (b) => rasterOf(b, (problem) => problems.push(problem)),
  };
  try {
    const { lines, warnings } = await run(parseArgs(args), host);
    if (problems.length) throw new Error(problems.join("\n"));
    await shell.finish(0, lines.join("\n"), warnings.join("\n"));
  } catch (e) {
    await shell.finish(1, "", `markup: ${e instanceof Error ? e.message : String(e)}`);
  }
}

async function start() {
  const shell = isTauri() ? await tauriShell() : browserShell();
  const { args, headless: hidden } = await shell.launch();
  if (hidden) return headless(shell, args);

  const scene = byId<HTMLCanvasElement>("scene");
  const app = await App.start(shell, new Stage(scene));
  const view = new View(app, scene, byId("ink"), byId("live"));
  const ui = new Ui(app, byId("ui"));
  new Input(app, view, byId("live"));
  bindKeys(app, ui);

  // The board's cursor follows the mode and tool.
  const refresh = app.refresh;
  app.refresh = () => {
    Object.assign(document.body.dataset, { mode: app.mode, tool: app.tool });
    refresh();
  };

  const measure = () => app.resize([innerWidth, innerHeight]);
  addEventListener("resize", measure);
  measure();
  await document.fonts.ready;
  app.refresh();

  shell.onDrop((items) => void app.open(items), (over) => document.body.classList.toggle("over", over));
  app.watchClose();
  await app.connect(__VERSION__).catch((e) => ui.say(`Connectors are off: ${e}`));
  if (args.length) await app.open(await Promise.all(args.map(shell.openPath)).catch((e) => (ui.say(String(e)), [])));

  if (import.meta.env.DEV) Object.assign(window, { app });
}

void start();
