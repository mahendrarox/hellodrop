import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const active = readFileSync("docs/build-spec-v9.md", "utf8").split("# History (superseded)")[0];
const remap = readFileSync("docs/rtm-v9-remap.md", "utf8").split("\n");
const pilot = active.slice(active.indexOf("### Local creator pilot"), active.indexOf("## 10."));
const cases = active.slice(active.indexOf("## 16."), active.indexOf("## 17."));

function checkMap(rd: string, ...ids: string[]) {
  const rows = remap.filter(line => line.includes("[#378 " + rd + "]"));
  assert.equal(rows.length, 1);
  const mapped = rows[0].split("|").slice(2, 4).join(", ").split(", ").map(s => s.trim());
  for (const id of ids) {
    assert.ok(mapped.includes(id), "Missing mapping for " + id);
    const definitions = active.split("\n").filter(line => line.startsWith(id + ". "));
    assert.equal(definitions.length, 1, "Expected one active definition of " + id);
    const section = id.startsWith("T-") ? cases : id.startsWith("K-") ? pilot : active;
    assert.ok(section.includes(definitions[0]), "Wrong section for " + id);
  }
}

test("[#378 RD-01] K-23 K-24 local selection and separate video formats", () => {
  checkMap("RD-01", "K-23", "K-24", "T-123", "T-124");
  assert.match(pilot, /up to three approved creators.*pickup location.*K-3 to K-6/);
  assert.match(pilot, /10–20 second vertical social videos.*6–10 second website loop/);
  assert.equal(pilot.split("\n").filter(line => line.startsWith("| ")).length - 1, 6);
  assert.match(cases, /T-123\..*cannot bypass a full cap/);
});

test("[#378 RD-02] K-25 K-26 protect approvals, separate consent and count paid demand", () => {
  checkMap("RD-02", "K-25", "K-26", "T-124", "T-125", "T-126");
  assert.match(pilot, /Disclose payment or a free tasting.*restaurant confirms.*founder authorizes.*R-20/);
  assert.match(pilot, /Holds never count.*Preserve that time on resale.*active non-buyers once per run/);
  assert.match(cases, /T-124\..*Missing rights.*blocks sharing/);
  assert.match(cases, /T-125\..*one redemption and one earning.*no DropList join/);
  assert.match(cases, /T-126\..*pending request count as one.*requests fall to zero/);
});

test("[#378 RD-03] K-27 E-10 verify the illustrative contribution in cents and the spending limits", () => {
  checkMap("RD-03", "K-27", "E-10", "T-127");
  assert.match(pilot, /No retainers, view bonuses, CPM payments.*E-10.*founder decision/);
  const example = pilot.split("**Illustrative run only.**")[1];
  assert.match(example, /25 one-unit orders.*15% commission/);
  const dollars = Array.from(example.matchAll(/\$(\d+(?:\.\d{2})?)/g), m => Math.round(Number(m[1]) * 100));
  const [price, gross, commission, processing, processingTotal, fee, feeTotal, remaining, perOrder] = dollars;
  assert.equal(dollars.length, 9);
  assert.equal(gross, 25 * price);
  assert.equal(commission, gross * 15 / 100);
  assert.equal(processingTotal, 25 * processing);
  assert.equal(feeTotal, 25 * fee);
  assert.equal(remaining, commission - processingTotal - feeTotal);
  assert.equal(remaining, 3050);
  assert.equal(perOrder, remaining / 25);
  assert.match(cases, /T-127\..*\$30\.50.*zero redemptions shows N\/A.*neither run authorizes expansion/);
});
