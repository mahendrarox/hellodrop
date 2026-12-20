import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const active = readFileSync("docs/build-spec-v9.md", "utf8").split("# History (superseded)")[0];
const later = active.slice(active.indexOf("## 15."), active.indexOf("## 16."));
const cases = active.slice(active.indexOf("## 16."), active.indexOf("## 17."));
const map = readFileSync("docs/rtm-v9-remap.md", "utf8");

function entry(id: string) {
  const lines = (id.startsWith("T-") ? cases : later).split("\n")
    .filter(line => line.startsWith(id + ". "));
  assert.equal(lines.length, 1, id + " must have one active definition in the right section");
  return lines[0];
}

function mapped(rd: string, requirement: string, ...ids: string[]) {
  const row = map.split("\n").find(line => line.includes("[#376 " + rd + "]"));
  assert.ok(row?.includes(requirement));
  for (const id of ids) {
    assert.ok(row?.includes(id), "Missing mapping for " + id);
    entry(id);
  }
}

test("[#376 RD-01] v9 F-19 F-21 keeps pledges excluded and commits supply before payment", () => {
  assert.doesNotMatch(entry("F-19"), /AI agents/i);
  assert.match(entry("F-19"), /demand pledges/);
  assert.match(later, /contribution after processing and creator fees/);
  assert.match(entry("F-21"), /No minimum group size.*exclusive price.*exclusive dish.*reserved capacity/);
  assert.match(entry("F-21"), /restaurant confirms.*founder authorizes.*R-20.*both reconfirm/);
  assert.match(entry("T-118"), /single paid claim stands.*both parties reconfirm/);
  mapped("RD-01", "F-21", "T-118");
});

test("[#376 RD-02] v9 F-22 limits discovery to current public inventory", () => {
  assert.match(entry("F-22"), /read-only, off by default.*owner approval.*approved live run.*permission for this channel/);
  assert.match(entry("F-22"), /D-17.*time checked.*L-10.*unverifiable.*Exclude test inventory, private terms and customer data/);
  assert.match(entry("T-119"), /25-unit.*18 paid and 2 held returns 5 available/);
  assert.match(entry("T-120"), /cannot accept a new hold.*customer must confirm/);
  mapped("RD-02", "F-22", "T-119", "T-120");
});

test("[#376 RD-03] v9 F-23 separates referrals from reservations and creator earnings", () => {
  assert.match(entry("F-23"), /creates no hold.*explicit choice.*fresh confirmation/);
  assert.match(entry("F-23"), /one inventory pool.*per-phone limit.*atomic hold.*No autonomous purchases/);
  assert.match(entry("F-23"), /separately from creator attribution.*cannot overwrite creator credit/);
  assert.match(entry("T-121"), /At most one hold succeeds.*phone limit/);
  assert.match(entry("T-122"), /one order and one redemption.*no additional payout or marketing consent/);
  mapped("RD-03", "F-23", "T-121", "T-122");
});
