/**
 * Operator-run smoke: HUNTER_SMOKE_URL=https://<staging> HUNTER_OPERATOR_TOKEN=... npm run hunter:smoke -- "Restaurant" "City, ST" ...
 * Staging only, explicitly operator authorized. Never run by CI. Prints a sanitized receipt.
 */
import { runSmoke } from "../lib/hunter/smoke.ts";

const url = process.env.HUNTER_SMOKE_URL, token = process.env.HUNTER_OPERATOR_TOKEN;
if (!url || !token) { console.error("Set HUNTER_SMOKE_URL and HUNTER_OPERATOR_TOKEN. Staging acceptance stays BLOCKED without them."); process.exit(1); }
const a = process.argv.slice(2);
if (a.length < 2 || a.length % 2) { console.error('usage: hunter:smoke "Name" "City, ST" ["Name" "City, ST"]...'); process.exit(1); }
const cases = Array.from({ length: a.length / 2 }, (_, i) => ({ label: `Case ${i + 1}`, name: a[2 * i], cityState: a[2 * i + 1] }));
console.log(await runSmoke(url, token, cases));
