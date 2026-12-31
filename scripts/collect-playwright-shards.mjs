// Collect one nonempty blob per expected shard. Never accept an incomplete
// report as evidence of the full suite; merge-reports validates the zip data.
import { readdirSync, statSync, mkdirSync, copyFileSync, constants } from "node:fs";
import { join } from "node:path";
const [input, output] = process.argv.slice(2);
if (!input || !output) throw new Error("Expected input and output directories");
const expected = Array.from({ length: 4 }, (_, i) => "playwright-blob-" + (i + 1));
const actual = readdirSync(input, { withFileTypes: true });
if (actual.length !== expected.length || actual.some(e => !e.isDirectory() || !expected.includes(e.name))) {
  throw new Error("Expected exactly four distinct shard artifact directories");
}
const blobs = expected.map((name, i) => {
  const dir = join(input, name);
  const files = readdirSync(dir, { withFileTypes: true });
  if (files.length !== 1 || !files[0].isFile() || !files[0].name.endsWith(".zip")) {
    throw new Error("Expected exactly one blob zip for " + name);
  }
  const path = join(dir, files[0].name);
  if (statSync(path).size === 0) throw new Error("Empty blob for " + name);
  return { path, name: "shard-" + (i + 1) + ".zip" };
});
// A fresh output directory avoids mixing in stale blob reports.
mkdirSync(output);
for (const blob of blobs) copyFileSync(blob.path, join(output, blob.name), constants.COPYFILE_EXCL);
