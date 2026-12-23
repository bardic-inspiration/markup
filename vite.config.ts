import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { zipSync } from "fflate";
import { defineConfig, type Plugin } from "vite";

const at = (path: string) => join(import.meta.dirname, "node_modules", path);

/** Files that libraries fetch by name at run time, served from the app itself. Nothing comes from a CDN. */
const RUNTIME: Record<string, string> = {
  "lib/pdf/cmaps": at("pdfjs-dist/cmaps"),
  "lib/pdf/fonts": at("pdfjs-dist/standard_fonts"),
  "lib/pdf/wasm": at("pdfjs-dist/wasm"),
  "lib/pdf/icc": at("pdfjs-dist/iccs"),
};
const FILES: Record<string, string> = {
  "lib/rhino/rhino3dm.js": at("rhino3dm/rhino3dm.js"),
  "lib/rhino/rhino3dm.wasm": at("rhino3dm/rhino3dm.wasm"),
};

const EXAMPLES = join(import.meta.dirname, "examples");

/** Each example as one zip, and a picture of its first view for the start screen. */
function example(name: string): Record<string, () => Uint8Array> {
  const root = join(EXAMPLES, `${name}.markup`);
  const file = (path: string) => new Uint8Array(readFileSync(join(root, path)));
  return {
    [`examples/${name}.markup.zip`]: () => {
      const all = readdirSync(root, { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
      // The pictures are for people and agents reading the folder. The app draws its own.
      const paths = all.map((f) => relative(root, join(f.parentPath, f.name)).replaceAll("\\", "/")).filter((path) => !path.endsWith(".png"));
      return zipSync(Object.fromEntries(paths.map((path) => [path, file(path)])));
    },
    [`examples/${name}.png`]: () => file(`canvases/${JSON.parse(readFileSync(join(root, "project.json"), "utf8")).canvases[0]}.png`),
  };
}

const TYPES: Record<string, string> = { wasm: "application/wasm", js: "text/javascript", png: "image/png" };

function runtimeFiles(): Plugin {
  const all: Record<string, () => Uint8Array> = {};
  const add = (to: string, from: string) => (all[to] = () => new Uint8Array(readFileSync(from)));
  for (const [to, from] of Object.entries(FILES)) add(to, from);
  for (const [to, from] of Object.entries(RUNTIME)) for (const f of readdirSync(from)) add(`${to}/${f}`, join(from, f));
  for (const f of readdirSync(EXAMPLES)) if (f.endsWith(".markup")) Object.assign(all, example(f.slice(0, -".markup".length)));
  return {
    name: "runtime-files",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? "").slice(1).split("?")[0];
        if (!all[path]) return next();
        res.setHeader("Content-Type", TYPES[path.split(".").at(-1)!] ?? "application/octet-stream");
        res.end(all[path]());
      });
    },
    generateBundle() {
      for (const [fileName, read] of Object.entries(all)) this.emitFile({ type: "asset", fileName, source: read() });
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [runtimeFiles()],
  define: { __VERSION__: JSON.stringify(JSON.parse(readFileSync("package.json", "utf8")).version) },
  build: { target: "es2023", chunkSizeWarningLimit: 4000, license: { fileName: "THIRD-PARTY.md" } },
  server: { port: 5173, strictPort: true },
  test: { include: ["tests/**/*.test.ts"] },
} as Parameters<typeof defineConfig>[0]);
