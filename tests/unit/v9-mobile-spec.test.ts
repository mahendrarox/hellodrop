import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Requirements publication checks only. UI behavior needs separate browser evidence.
const source = readFileSync(resolve(import.meta.dirname, "../../docs/build-spec-v9.md"), "utf8");
const [active, history, ...extra] = source.split("# History (superseded)");
const statements = active.split("\n");
function check(id: string, ...patterns: RegExp[]) {
  const matches = statements.filter(line => line.startsWith(id + ". "));
  assert.equal(matches.length, 1, id + " should have exactly one active definition");
  for (const pattern of patterns) assert.match(matches[0], pattern, id + " missing " + pattern);
}

test("[#312 RD-01] v9 records dish discovery and one selected offer across media, pickup and price", () => {
  assert.match(active, /December 16, 2026 · Approved mobile design/);
  check("D-6", /dish_key/, /Biryani/, /Pulav/);
  check("D-41", /All areas/, /pickup areas/, /refresh every tab/);
  check("D-48", /poster/, /duplicate variants/, /selected state/);
  check("D-49", /entire row/, /lowest price/, /earliest pickup/, /most servings/);
  check("D-50", /poster, video/, /pickup, availability, price/, /never starts a hold/);
  check("D-51", /one choice/i, /two to four/i, /five to ten/i, /above ten/i);
  check("T-101", /Prosper/, /Frisco/);
  check("T-102", /playing clip/, /retry/);
  check("T-103", /three sorts/);
  check("T-105", /1, 2, 4, 5, 10 and 11/);
});

test("[#312 RD-02] v9 specifies View details parity, thresholds and restoring the selected Drop", () => {
  check("D-30", /Tap or click View details/, /swipe up/, /50 CSS pixels/, /D-38/);
  check("D-38", /scrollable sheet/, /Contains/, /Where, How, When and Price/);
  check("D-52", /details_opened/, /never initiates a claim/);
  check("D-53", /Return focus/, /video position/, /previously playing/);
  check("T-8", /49 px/, /50 px/, /sideways/);
  check("T-104", /tap and by swipe/, /zero holds or purchases/);
});

test("[#312 RD-03] v9 keeps all active IDs unique, History intact and launch gates in place", () => {
  for (const [family, last] of [["D",53], ["T",105]] as const) {
    for (let i = 1; i <= last; ++i) check(family + "-" + i);
  }
  assert.equal(extra.length, 0);
  // Digest of the superseded text on main at a369b0d.
  assert.equal(createHash("sha256").update(history).digest("hex"),
    "7e7de4f815f798ab0ea83ee82617d65db2378c2231e0e3339c16f44d7aeb5d91");
  for (const setting of ["LIVE_PAYMENTS","DROPLIST_ENABLED","CREATOR_PROGRAM_ENABLED","FILTER_MODE_RELEASED"]) {
    assert.ok(active.includes("| " + setting + " | off |"), setting);
  }
  assert.ok(active.includes("| MAX_RESTAURANTS_PER_AREA | 7 |"));
  assert.ok(active.includes("| ONE_RESTAURANT_PER_CUISINE | on |"));
  check("R-5", /activation is refused/);
  check("P-6", /verified consent/);
});
