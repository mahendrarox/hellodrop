#!/usr/bin/env node
/**
 * Claude's validation path for acceptance-criterion evidence (Issue #143).
 *
 * `npm run validate:prepr` ends with this script, so a missing or mis-tagged
 * `[#<issue> RD-NN]` test fails in front of Claude while it is still working
 * and can repair the tag. The pre-PR gate and the publish job run
 * scripts/rd-evidence.mjs again afterwards as a second pass.
 *
 * The running Issue is named by RD_ISSUE_NUMBER (falling back to
 * ISSUE_NUMBER). Its body comes from RD_ISSUE_BODY_FILE, or - when only the
 * number is known - is read live with `gh issue view`, exactly as the publish
 * job does. With no issue number (a local run) the check is skipped, exit 0.
 * With a number but no readable body, it fails closed.
 *
 * Overrides for tests: RD_JUNIT, RD_PW_JSON.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const env = process.env;
const issue = (env.RD_ISSUE_NUMBER || env.ISSUE_NUMBER || "").trim();

if (!issue) {
  console.log("RD evidence check skipped: no issue number (RD_ISSUE_NUMBER) - local run.");
  process.exit(0);
}
if (!/^\d+$/.test(issue)) {
  console.error(`RD evidence check FAILED: issue number must be digits only; got "${issue}".`);
  process.exit(1);
}

let bodyFile = env.RD_ISSUE_BODY_FILE;
if (bodyFile && !existsSync(bodyFile)) {
  console.error(`RD evidence check FAILED: issue body file not found: ${bodyFile}`);
  process.exit(1);
}
if (!bodyFile) {
  const repo = env.GITHUB_REPOSITORY;
  const args = ["issue", "view", issue, "--json", "body", "--jq", ".body"];
  if (repo) args.push("--repo", repo);
  const r = spawnSync("gh", args, { encoding: "utf8" });
  if (r.status !== 0 || !r.stdout || !r.stdout.trim()) {
    console.error(
      `RD evidence check FAILED: the body of issue #${issue} could not be read, so its criteria cannot be checked.`,
    );
    process.exit(1);
  }
  bodyFile = join(mkdtempSync(join(tmpdir(), "rd-")), "issue-body.md");
  writeFileSync(bodyFile, r.stdout);
}

const junit = env.RD_JUNIT || "test-reports/unit-junit.xml";
const pw = env.RD_PW_JSON || "playwright-results/results.json";
const args = [join(here, "rd-evidence.mjs"), "--issue", issue, "--body", bodyFile, "--junit", junit];
if (existsSync(pw)) args.push("--pw-json", pw);

const res = spawnSync(process.execPath, args, { encoding: "utf8" });
process.stdout.write(res.stdout ?? "");
process.stderr.write(res.stderr ?? "");
if (res.status === 0) {
  console.log(`RD evidence check passed for issue #${issue}.`);
  process.exit(0);
}
const missing = (res.stdout ?? "")
  .split("\n")
  .filter((l) => /^\| RD-\d+ \|/.test(l) && !/\| PASS \|\s*$/.test(l))
  .map((l) => l.split("|")[1].trim());
console.error(
  `RD evidence check FAILED for issue #${issue}.` +
    (missing.length
      ? ` No passing test tagged "[#${issue} RD-NN]" for: ${missing.join(", ")}. Fix the test title tag (exactly [#${issue} RD-NN]) and re-run npm run validate:prepr.`
      : ""),
);
process.exit(1);
