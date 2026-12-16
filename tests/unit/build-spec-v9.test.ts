import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
const ROOT = resolve(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
describe("build spec v9 publication", () => {
  it("[#298 RD-01] spec header FINAL, supersedes V2.60, Marshall two-gate, LIVE_PAYMENTS off", () => {
    const s = read("docs/build-spec-v9.md");
    assert.match(s, /Build Spec v9 \u2014 FINAL/);
    assert.match(s, /supersedes V2\.60/);
    assert.match(s, /Marshall two gates/);
    assert.match(s, /LIVE_PAYMENTS is off/);
  });
  it("[#298 RD-02] HANDOFF and WORKING-RULES point to v9 with F1a/F1b and no DB before F1b", () => {
    assert.match(read("HANDOFF.md"), /docs\/build-spec-v9\.md/);
    assert.match(read("HANDOFF.md"), /F1a/);
    assert.match(read("WORKING-RULES.md"), /No database modification before F1b/);
  });
  it("[#298 RD-03] RTM remap preserves traceability with V2.60 disposition", () => {
    const s = read("docs/rtm-v9-remap.md");
    assert.match(s, /remap, not retire/);
    assert.match(s, /archived-history/);
  });
  it("[#298 RD-04] spec launch settings and commerce anchors present", () => {
    const s = read("docs/build-spec-v9.md");
    assert.match(s, /MAX_UNITS_PER_PHONE \| 4/);
    assert.match(s, /HOLD_MINUTES \| 5/);
    assert.match(s, /paid_units \+ held_units/);
  });
});
