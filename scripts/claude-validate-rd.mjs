#!/usr/bin/env node
/**
 * Claude's own RD-evidence check - a SEPARATE command from `validate:prepr`.
 *
 *   ISSUE_NUMBER=144 npm run validate:rd
 *   node scripts/claude-validate-rd.mjs --issue 144 [--body FILE] [--junit FILE] [--pw-json FILE]
 *
 * Run it after `npm run validate:prepr` (which writes the test reports), so a
 * wrong or missing `[#<issue> RD-NN]` tag fails in front of Claude while it can
 * still repair it. The pre-PR gate runs the same scripts/rd-evidence.mjs again
 * as a second pass and fails closed.
 *
 * `validate:prepr` is pinned verbatim by claude-task.yml and must never be
 * edited; that is why this is its own command.
 *
 * No issue number (a local run) -> the check is skipped, exit 0.
 * Anything unreadable -> exit 1 (fail closed).
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const arg = (n) => {
  const i = process.argv.indexOf(`--${n}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};

const issue = (arg("issue") ?? process.env.ISSUE_NUMBER ?? "").trim();
if (issue === "") {
  console.log("validate:rd: no issue number (--issue or ISSUE_NUMBER); RD-evidence check skipped.");
  process.exit(0);
}
if (!/^\d+$/.test(issue)) {
  console.error(`validate:rd: issue number must be digits only; got "${issue}".`);
  process.exit(1);
}

const here = dirname(fileURLToPath(import.meta.url));
const junit = arg("junit") ?? resolve("test-reports/unit-junit.xml");
const pwArg = arg("pw-json") ?? resolve("playwright-results/results.json");

let bodyFile = arg("body");
if (!bodyFile) {
  const args = ["issue", "view", issue, "--json", "body", "--jq", ".body"];
  if (process.env.GITHUB_REPOSITORY) args.push("--repo", process.env.GITHUB_REPOSITORY);
  const r = spawnSync("gh", args, { encoding: "utf8" });
  if (r.status !== 0 || !r.stdout.trim()) {
    console.error(`validate:rd: could not read the body of Issue #${issue}; failing closed.`);
    process.exit(1);
  }
  bodyFile = join(mkdtempSync(join(tmpdir(), "rd-body-")), "issue-body.md");
  writeFileSync(bodyFile, r.stdout);
} else if (!existsSync(bodyFile)) {
  console.error(`validate:rd: issue body file not found: ${bodyFile}; failing closed.`);
  process.exit(1);
}

const evArgs = [join(here, "rd-evidence.mjs"), "--issue", issue, "--body", bodyFile, "--junit", junit];
if (existsSync(pwArg)) evArgs.push("--pw-json", pwArg);
const r = spawnSync(process.execPath, evArgs, { encoding: "utf8" });
process.stderr.write(r.stderr ?? "");
process.stdout.write(r.stdout ?? "");

if (r.status === 0) {
  console.log(`validate:rd: every RD criterion of Issue #${issue} has a passing [#${issue} RD-NN] test.`);
  process.exit(0);
}

const missing = (r.stdout ?? "")
  .split("\n")
  .map((l) => /^\|\s*(RD-\d+)\s*\|.*\|\s*(FAIL|NO TEST|SKIPPED ONLY)\s*\|\s*$/.exec(l))
  .filter(Boolean)
  .map((m) => `${m[1]} (${m[2]})`);
console.error(
  `validate:rd: FAILED for Issue #${issue}. ` +
    (missing.length
      ? `Criteria without a passing test: ${missing.join(", ")}. Tag the proving test \`[#${issue} RD-NN]\` and re-run.`
      : "The RD evidence could not be built (see above)."),
);
process.exit(1);
