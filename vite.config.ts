import { createReadStream, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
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

function runtimeFiles(): Plugin {
  const all: Record<string, string> = { ...FILES };
  for (const [to, from] of Object.entries(RUNTIME)) for (const f of readdirSync(from)) all[`${to}/${f}`] = join(from, f);
  return {
    name: "runtime-files",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const file = all[(req.url ?? "").slice(1).split("?")[0]];
        if (!file) return next();
        if (file.endsWith(".wasm")) res.setHeader("Content-Type", "application/wasm");
        if (file.endsWith(".js")) res.setHeader("Content-Type", "text/javascript");
        res.setHeader("Content-Length", statSync(file).size);
        createReadStream(file).pipe(res);
      });
    },
    generateBundle() {
      for (const [fileName, from] of Object.entries(all)) {
        this.emitFile({ type: "asset", fileName, source: readFileSync(from) });
      }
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
