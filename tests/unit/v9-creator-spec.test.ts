import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const read = (p: string) => readFileSync(resolve(import.meta.dirname, "../../", p), "utf8");
const [active, history, ...rest] = read("docs/build-spec-v9.md").split("# History (superseded)");
const lines = active.split("\n");
function check(id: string, ...patterns: RegExp[]) {
  const matches = lines.filter(line => line.startsWith(id + ". "));
  assert.equal(matches.length, 1, id);
  for (const pattern of patterns) assert.match(matches[0], pattern, id + " missing " + pattern);
}
// Documentation acceptance only. These checks do not prove runtime behavior.
test("[#342 RD-01] launch-critical creators preserve all existing launch gates and distinguish social media", () => {
  check("S-4", /minimum creator phase 2e/, /every gate in section 13/, /production SMS/);
  check("K-1", /verified by text code/, /approved metro/);
  check("K-3", /fee|reward schedule/, /Get my link/);
  check("K-4", /one primary creator/, /within the cap/);
  check("K-7", /6 to 10 seconds/, /10 to 20 second/);
  check("K-8", /clearly disclosed/, /No fake reviews/);
  check("K-9", /approved by an admin/, /exact asset version/);
  check("K-13", /Advanced phase 4/, /stay unavailable/);
  check("T-110", /10 to 20 second/, /6 to 10 seconds/, /publication approvals/);
  for (const flag of ["LIVE_PAYMENTS","DROPLIST_ENABLED","CREATOR_PROGRAM_ENABLED","FILTER_MODE_RELEASED"]) {
    assert.ok(active.includes("| " + flag + " | off |"), flag);
  }
  assert.match(active, /Marshall two gates/);
  assert.match(active, /oversell test \(T-20\).*50 concurrent customers/);
  assert.match(active, /owner only, one real payment, scan, refund and settlement/);
  assert.match(active, /creator disclosure wording is confirmed, and tax handling/);
  assert.equal(rest.length, 0);
  assert.equal(createHash("sha256").update(history).digest("hex"), "7e7de4f815f798ab0ea83ee82617d65db2378c2231e0e3339c16f44d7aeb5d91");
});

test("[#342 RD-02] active attribution rules and cases cover qualification, metro, reservation, consumption and identity", () => {
  assert.match(active, /\| ATTRIBUTION_HOURS \| 24 \|/);
  assert.doesNotMatch(active, /\| ATTRIBUTION_DAYS \||\| ATTRIBUTION_PROTECT_HOURS \|/);
  check("L-11", /without adding history/, /plain address/);
  assert.match(active, /continuing credit means only the existing eligible referral.*approved metro scope/);
  check("A-1", /half-open window/, /exactly 24 hours/, /approved.*click and hold/);
  check("A-2", /most recent qualified/, /no first-click protection/, /no.*older-visit fallback/);
  check("A-3", /page reloads/, /prefetch/, /never create or extend/, /fail closed/);
  check("A-4", /idempotent/, /scope at qualification/, /never credited/);
  check("A-6", /signed in/, /never links a browser/);
  check("A-7", /locked transaction/, /without credit/);
  check("A-8", /write-once/, /consumes its reservation once/, /terminal nonpayment/, /without extending/);
  check("A-9", /Typing a phone number never links/);
  check("C-8", /Atomically reserve/, /competing checkout/);
  check("C-13", /atomically and idempotently/);
  for (const id of ["T-53","T-55","T-56","T-57","T-106","T-107","T-108"]) check(id);
  check("T-56", /exactly 24h/);
  check("T-106", /Prosper/, /Austin/, /No older fallback/);
  check("T-107", /concurrent holds/, /consumes?/, /no commission/);
});

test("[#342 RD-03] rates, duplicate guard, reconciliation and shadow analytics are specified and mapped", () => {
  assert.match(active, /\| CREATOR_FEE_NEW_CENTS \| 150 \|/);
  assert.match(active, /\| CREATOR_FEE_RETURNING_CENTS \| 75 \|/);
  check("A-13", /locked accepted-payment ledger/, /held for review/, /No duplicate acquisition bonus/);
  check("A-14", /held for review/, /both redemption and review clearance/);
  check("E-1", /one potentially payable earning per customer and run/, /snapshotted/, /amount never changes/, /No commission for organic returns/);
  check("E-2", /customer's price and the restaurant's payout are unaffected/, /Preannounce/, /recorded founder override/);
  check("E-9", /weekly reconciliation/, /verified transfer reference/, /distinct owner authorization/);
  check("E-10", /10 to 20 runs/, /1h, 6h, 12h, 24h, 72h and 7d/, /without adjusting historic earnings/);
  check("T-63", /150 cents/, /75 cents/, /held/);
  check("T-108", /split claims/, /premium.*only once/);
  check("T-109", /negative projected contribution/, /Customer total and restaurant payout unchanged/);
  check("T-111", /reconciled payable amounts once/, /cannot resend/);
  check("T-112", /No retroactive payouts/, /private customer data/);
  for (let i=1; i<=100; ++i) check("T-"+i);
  // T-101..105 are independently scoped by #314.
  for (let i=106; i<=112; ++i) check("T-"+i);
  const ids = lines.map(l => l.match(/^([A-Z]+-\d+)\. /)?.[1]).filter(Boolean);
  assert.equal(new Set(ids).size, ids.length);
  const rtm = read("docs/rtm-v9-remap.md");
  for (let i=1; i<=3; ++i) assert.ok(rtm.includes("[#342 RD-0"+i+"]"));
  assert.match(rtm, /T-106–T-112/);
  assert.match(rtm, /not implementation or deployment evidence/);
});
