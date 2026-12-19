// Copy the pinned browser runtime only. No credentials, candidate SQL,
// fixtures or application data in these static files.
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const dist = dirname(fileURLToPath(import.meta.resolve("@electric-sql/pglite")));
const target = "public/rehearsal-runtime";
mkdirSync(target, { recursive: true });
// A binary suffix keeps the browser in charge of decoding these files.
// Keep the originals for browsers without streaming gzip support.
for (const file of ["pglite.wasm", "pglite.data"]) {
  writeFileSync(join(target, file + ".gzip.bin"), gzipSync(readFileSync(join(dist, file)), { level: 9 }));
}
for (const file of readdirSync(dist)) {
  if (/^(?:index\.js|chunk-[A-Z0-9]+\.js|pglite\.(?:wasm|data))$/.test(file))
    copyFileSync(join(dist, file), join(target, file));
}
copyFileSync(join(dist, "..", "LICENSE"), join(target, "LICENSE.txt"));
