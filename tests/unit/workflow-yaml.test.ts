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

// ---- Issue #164: checkout before the Claude step ----
const job = () => load("claude-task.yml").jobs["claude-task"];
const idx = (name: string) => {
  const i = job().steps.findIndex((s: any) => s.name === name);
  assert.ok(i >= 0, `step "${name}" exists`);
  return i;
};
const claudeIdx = () => idx("Run Claude Code");
const newCheckoutIdx = () => {
  const i = job().steps.findIndex((s: any) => /^actions\/checkout@v4$/.test(s.uses ?? "") && job().steps.indexOf(s) < claudeIdx());
  assert.ok(i >= 0, "checkout step before Run Claude Code exists");
  return i;
};

test("[#164 RD-01] claude-task.yml parses as valid YAML", () => {
  assert.doesNotThrow(() => load("claude-task.yml"));
});

test("[#164 RD-02] actions/checkout@v4 step comes before Run Claude Code", () => {
  assert.ok(newCheckoutIdx() < claudeIdx());
});

test("[#164 RD-03] new checkout has exactly the same if as Run Claude Code", () => {
  const steps = job().steps;
  assert.equal(steps[newCheckoutIdx()].if, steps[claudeIdx()].if);
  assert.equal(steps[claudeIdx()].if, "steps.preflight.outputs.skip != 'true' && steps.preflight.outputs.recovery != 'true'");
});

test("[#164 RD-04] new checkout sets persist-credentials to false", () => {
  assert.equal(job().steps[newCheckoutIdx()].with["persist-credentials"], false);
});

test("[#164 RD-05] Run Claude Code keeps its pinned action and workflows write grant", () => {
  const s = job().steps[claudeIdx()];
  assert.equal(s.uses, "anthropics/claude-code-action@4411a9e9b0283becf4b924f7bce360fd7756c78c");
  assert.equal(s.with.additional_permissions, "workflows: write\n");
});

test("[#164 RD-06] pushed-branch checkout still follows the branch lookup with exact inputs", () => {
  const lookup = idx("Look for the pushed branch");
  const i = idx("Check out the pushed branch");
  assert.ok(i > lookup);
  const s = job().steps[i];
  assert.equal(s.uses, "actions/checkout@v4");
  assert.equal(s.with.ref, "${{ steps.preflight.outputs.expected_branch }}");
  assert.equal(s.with["fetch-depth"], 0);
  assert.equal(s.with["persist-credentials"], false);
});

test("[#164 RD-07] Preflight and Claim the Issue precede the new checkout", () => {
  const c = newCheckoutIdx();
  assert.ok(idx("Preflight") < idx("Claim the Issue"));
  assert.ok(idx("Claim the Issue") < c);
});

test("[#164 RD-08] triggers and Implement job permissions are unchanged", () => {
  const d = load("claude-task.yml");
  assert.deepEqual(Object.keys(d.on).sort(), ["issues", "workflow_dispatch"]);
  assert.deepEqual(d.on.issues, { types: ["labeled"] });
  assert.deepEqual(job().permissions, { contents: "write", "pull-requests": "read", issues: "write", "id-token": "write" });
});

test("[#208 RD-09] manual founder gate, staging first, both production domains after promotion", () => {
  const flow = load("promote-production.yml");
  assert.deepEqual(Object.keys(flow.on), ["workflow_dispatch"]);
  const job = flow.jobs.promote;
  assert.equal(job.steps[0].name, "Founder-only check");
  assert.equal(job.env.EXPECTED_ENVIRONMENT, "staging");
  const smoke = job.steps.findIndex((s: Step) => s.run?.includes("scripts/smoke.ts"));
  const promote = job.steps.findIndex((s: Step) => s.run?.includes("vercel promote"));
  assert.ok(smoke > 0 && promote > smoke);
  const verify = job.steps[promote + 1];
  assert.equal(verify.env.EXPECTED_ENVIRONMENT, "production");
  assert.ok(verify.run.includes("for host in https://www.hellodrop.ai https://studio.hellodrop.ai; do"));
  assert.ok(verify.run.includes('STAGING_URL="$host" node --import tsx scripts/smoke.ts || failed=1'));
  assert.ok(verify.run.includes('if [ "$failed" = 0 ]; then exit 0; fi'));
});
