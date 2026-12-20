// Server-side asset loader. Only the gated page may include this synthetic schema.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { stagingPreviewAllowed } from "../feed/preview";
import type { EnvLike } from "../env/guards";

export function rehearsalAllowed(env: EnvLike) {
  return stagingPreviewAllowed(env) && (env.LIVE_PAYMENTS === undefined || env.LIVE_PAYMENTS === "off");
}
export function feedTestAllowed(env: EnvLike) {
  return rehearsalAllowed(env) && (env.CLAIMS_PAUSED === undefined || env.CLAIMS_PAUSED === "off");
}
export function rehearsalSchema() {
  return [
    "001_inventory",
    "002_reservations",
    "003_payment_passes",
    "004_redemption_refunds",
    "005_settlement",
    "006_droplist",
    "007_creators",
    "008_demand",
  ]
    .map((f) => readFileSync(join(process.cwd(), "db/candidates", f + ".sql"), "utf8"))
    .join("\n");
}
