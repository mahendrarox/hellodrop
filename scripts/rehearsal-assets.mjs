// Copy the pinned browser runtime only. No credentials, candidate SQL,
// fixtures or application data in these static files.
import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const dist = dirname(fileURLToPath(import.meta.resolve("@electric-sql/pglite")));
const target = "public/rehearsal-runtime";
mkdirSync(target, { recursive: true });
for (const file of readdirSync(dist)) {
  if (/^(?:index\.js|chunk-[A-Z0-9]+\.js|pglite\.(?:wasm|data))$/.test(file))
    copyFileSync(join(dist, file), join(target, file));
}
copyFileSync(join(dist, "..", "LICENSE"), join(target, "LICENSE.txt"));
