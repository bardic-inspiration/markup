/** What the app needs from whatever it runs in. The desktop shell and a plain browser both provide it. */

import type { Bundle, Files } from "../core/format.ts";

export interface Picked {
  name: string;
  /** Full path, where there is one. */
  path: string | null;
  bytes(): Promise<Uint8Array>;
}

/** Something chosen or dropped: a file, or a project folder. */
export type Opened = { file: Picked } | { project: string };

export interface Launch {
  args: string[];
  /** Run a command and quit, without a window. */
  headless: boolean;
}

export interface Bridge {
  /** Starts listening for connectors on this machine. `text` is null when a peer has gone. */
  listen(onLine: (peer: number, text: string | null) => void): Promise<void>;
  send(peer: number, text: string): void;
}

export interface Shell {
  /** Whether projects are saved in place, rather than downloaded. */
  readonly files: boolean;
  readonly bridge: Bridge | null;
  launch(): Promise<Launch>;
  finish(code: number, out: string, err: string): Promise<void>;
  setTitle(title: string): void;

  pickFiles(extensions: string[]): Promise<Opened[]>;
  pickFolder(title: string): Promise<string | null>;
  /** Where to save a project. A path ending in .zip means a single file. */
  pickSave(name: string, single: boolean): Promise<string | null>;
  onDrop(fn: (items: Opened[]) => void, hover: (over: boolean) => void): void;
  /** Before the window closes: if there is unsaved work, `ask` decides. */
  onClose(unsaved: () => boolean, ask: () => Promise<boolean>): void;

  openPath(path: string): Promise<Opened>;
  readProject(path: string): Promise<Bundle>;
  /** Writes a project. `files` is everything in it; only what changed is written. */
  saveProject(path: string, files: Files): Promise<void>;
  /** Writes files under a folder, or downloads them. Returns where they went. */
  writeFiles(folder: string | null, name: string, files: Files): Promise<string[]>;

  readConfig(): Promise<string | null>;
  writeConfig(text: string): Promise<void>;
  /** A text file named in the config, such as a palette on a file share. */
  readText(path: string): Promise<string | null>;
  /** Where the config lives, for people who want to edit it. */
  readonly configPath: string;
}
