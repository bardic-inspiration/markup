// Writes the example projects beside this folder. Vite reads the TypeScript, as it does for the app.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createServer } from "vite";

const vite = await createServer({ configFile: false, appType: "custom", logLevel: "error", server: { middlewareMode: true, ws: false }, optimizeDeps: { noDiscovery: true } });
const { examples } = await vite.ssrLoadModule("/examples/make/index.ts");
for (const [name, files] of Object.entries(await examples())) {
  for (const [path, bytes] of files) {
    const to = join(import.meta.dirname, "..", `${name}.markup`, path);
    mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, bytes);
  }
  console.log(`${name}: ${[...files.values()].reduce((n, b) => n + b.length, 0) >> 10} KB`);
}
await vite.close();
