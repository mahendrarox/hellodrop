// Isolated loopback rehearsal for the staging preview. No inherited credentials,
// .env files, provider URLs or synthetic clock. Run after npm run build.
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawn } from "node:child_process";

const port = Number(process.argv[2] ?? 3010);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error("Invalid port");
for (const file of [".env", ".env.local", ".env.production", ".env.production.local"]) {
  if (existsSync(file)) throw Error("Keyless rehearsal requires a clean checkout without " + file);
}
const dir = mkdtempSync(join(tmpdir(), "hellodrop-preview-"));
const server = spawn(
  process.execPath,
  [resolve("node_modules/next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(port)],
  {
    stdio: "inherit",
    env: {
      PORT: String(port),
      PATH: process.env.PATH,
      NODE_ENV: "production",
      NEXT_TELEMETRY_DISABLED: "1",
      HELLODROP_LOCAL_REHEARSAL: "1",
        HELLODROP_STAGING: "1",
      HELLODROP_ENV: "staging",
      LIVE_PAYMENTS: "off",
      HELLODROP_ALLOW_SMS: "false",
      HELLODROP_PRODUCTION_SUPABASE_REF: "productionprojref",
      NEXT_PUBLIC_SUPABASE_URL: "https://stagingprojectref.supabase.co",
      NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: "https://pay.example.invalid/blocked",
      ALERTS_FILE: join(dir, "alerts.jsonl"),
      REMINDERS_FILE: join(dir, "reminders.json"),
      DROPLIST_FILE: join(dir, "droplist.json"),
    },
  },
);
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => server.kill(signal));
server.on("exit", (code) => process.exit(code ?? 1));
