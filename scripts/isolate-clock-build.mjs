// Playwright starts these servers serially. Keep the last (ordinary) build
// in .next for #192. Each boundary server owns its own immutable output.
import { cpSync, mkdtempSync, renameSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawn } from "node:child_process";

const root = resolve("node_modules/.cache");
mkdirSync(root, { recursive: true });
const dir = mkdtempSync(join(root, "drop-clock-"));
renameSync(".next", join(dir, ".next"));
for (const file of ["next.config.mjs", "lib/env/deployment.mjs", "public", "package.json"])
  cpSync(file, join(dir, file), { recursive: true });
const server = spawn(process.execPath, [
  resolve("node_modules/next/dist/bin/next"), "start", dir, "-H", "127.0.0.1",
], { stdio: "inherit" });
server.on("exit", code => process.exit(code ?? 1));
