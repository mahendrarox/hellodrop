import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "yaml";

const DIR = resolve(import.meta.dirname, "../../.github/workflows");
// Strict parse: throws on any YAML error (including warnings), as GitHub would refuse the file.
const load = (name: string) => parse(readFileSync(resolve(DIR, name), "utf8"), { strict: true, prettyErrors: true });
type Step = { name?: string; run?: string };
const steps = (doc: any): Step[] => Object.values<any>(doc.jobs).flatMap((j) => j.steps ?? []);
const alertTitle = (doc: any) => {
  const s = steps(doc).find((x) => /gh issue create/.test(x.run ?? ""));
  assert.ok(s, "alert step exists");
  return /--title "([^"]*)"/.exec(s.run!)?.[1];
};

test("[#157 RD-01] daily-drift.yml parses as valid YAML", () => {
  assert.doesNotThrow(() => load("daily-drift.yml"));
});

test("[#157 RD-02] promote-production.yml parses as valid YAML", () => {
  assert.doesNotThrow(() => load("promote-production.yml"));
});

test("[#157 RD-03] every file under .github/workflows/ parses as valid YAML", () => {
  const files = readdirSync(DIR).filter((f) => /\.ya?ml$/.test(f));
  assert.ok(files.length > 0);
  for (const f of files) assert.doesNotThrow(() => load(f), `${f} must parse`);
});

test("[#157 RD-04] daily-drift alert step creates the exact drift Issue title", () => {
  assert.equal(alertTitle(load("daily-drift.yml")), "ALERT: staging drift - not serving main HEAD");
});

test("[#157 RD-05] promote-production alert step creates the exact promotion Issue title", () => {
  assert.equal(alertTitle(load("promote-production.yml")), "ALERT: production promotion not verified");
});

test("[#157 RD-06] triggers are unchanged", () => {
  const d = load("daily-drift.yml");
  assert.deepEqual(d.on.schedule, [{ cron: "17 13 * * *" }]);
  assert.ok("workflow_dispatch" in d.on);
  assert.deepEqual(Object.keys(d.on).sort(), ["schedule", "workflow_dispatch"]);
  assert.deepEqual(Object.keys(load("promote-production.yml").on), ["workflow_dispatch"]);
});
