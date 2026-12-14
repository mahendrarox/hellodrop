/**
 * Staging smoke for Hunter research (Issue #254 RD-08). Operator-authorized only: it spends real API money.
 *   HUNTER_SMOKE_BASE_URL=https://<staging> HUNTER_OPERATOR_TOKEN=... npm run hunter:smoke
 * Prints a sanitized receipt; never prints the token. Without both values it reports "blocked" and does nothing.
 */
import { buildReceipt, type SmokeCase } from "../lib/hunter/research/receipt";

const base = process.env.HUNTER_SMOKE_BASE_URL; const token = process.env.HUNTER_OPERATOR_TOKEN;
const queries = [
  { label: "dlf", name: "DLF - Desi Local Food", city: "Prosper", state: "TX" },
  { label: "unrelated", name: "Joe's Crab Shack", city: "Frisco", state: "TX" },
  { label: "nonexistent", name: "Zzqx Nonexistent Eatery", city: "Prosper", state: "TX" },
];
async function main() {
  if (!base || !token) { console.log(JSON.stringify(buildReceipt([], false), null, 2)); return; }
  const cases: SmokeCase[] = [];
  for (const { label, ...query } of queries) {
    try {
      const r = await fetch(`${base.replace(/\/$/, "")}/api/hunter/research`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ ...query, runId: label }) });
      cases.push({ label, query, response: await r.json() });
    } catch { cases.push({ label, query, response: null, error: "request failed" }); }
  }
  console.log(JSON.stringify(buildReceipt(cases, true), null, 2));
}
void main();
