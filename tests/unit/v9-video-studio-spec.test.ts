import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const active = readFileSync("docs/build-spec-v9.md", "utf8").split("# History (superseded)")[0];
const mapping = readFileSync("docs/rtm-v9-remap.md", "utf8").split("\n");
const studio = active.slice(active.indexOf("### HelloDrop AI Video Studio"), active.indexOf("## 13."));
const cases = active.slice(active.indexOf("## 16."), active.indexOf("## 17."));

function verify(rd: string, requirements: string[], tests: string[]) {
  const rows = mapping.filter(s => s.includes("[#383 " + rd + "]"));
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].split("|").slice(2, 4).map(s => s.trim()), [requirements.join(", "), tests.join(", ")]);
  for (const id of [...requirements, ...tests]) {
    const matches = active.split("\n").filter(s => s.startsWith(id + ". "));
    assert.equal(matches.length, 1, id);
    const section = tests.includes(id) ? cases : /^R-2[5-9]$/.test(id) ? studio : active;
    assert.ok(section.includes(matches[0]), id);
  }
}

test("[#383 RD-01] R-25 R-26 source rights and offer fidelity", () => {
  verify("RD-01", ["R-25", "R-26"], ["T-128", "T-129"]);
  assert.match(studio, /R-25\..*Instagram Reel.*YouTube.*public link grants no editing or hosting rights.*documented permission/);
  assert.match(studio, /R-26\..*timecodes.*approved offer.*cleared footage.*inflate servings.*Block misleading edits/);
  assert.match(cases, /T-128\..*Neither produces a playable copy.*uncleared song/);
  assert.match(cases, /T-129\..*block the misleading draft.*exactly one tray/);
});

test("[#383 RD-02] R-27 R-28 restaurant edits and shared feed", () => {
  verify("RD-02", ["R-27", "R-28", "D-34", "D-35", "D-36"], ["T-130", "T-131"]);
  assert.match(active, /\| Video and poster \|.*6–10 second loop.*15–20 second restaurant edit.*R-27/);
  assert.match(studio, /R-27\..*15–20 second, 9:16.*two seconds.*muted loop.*K-7 and K-24/);
  assert.match(studio, /R-28\..*same native HelloDrop player.*unavailable actions disabled.*selected poster.*no creator tag/);
  assert.match(cases, /T-130\..*Reject 14 and 21.*8-second website loop valid/);
  assert.match(cases, /T-131\..*iPhone Safari.*unchanged credit.*manual result/);
});

test("[#383 RD-03] R-29 R-20 versioned approvals and withdrawal", () => {
  verify("RD-03", ["R-29", "R-20"], ["T-132", "T-133"]);
  assert.match(studio, /R-29\..*restaurant confirms.*founder authorizes.*clears both approvals.*Never auto-publish/);
  assert.match(studio, /withdrawn.*suppress.*pause new claims.*Preserve existing passes/);
  assert.match(cases, /T-132\..*only the poster.*only the video.*Each clears both gates/);
  assert.match(cases, /T-133\..*approved fallback.*New claims pause.*existing pass remains usable/);
});
