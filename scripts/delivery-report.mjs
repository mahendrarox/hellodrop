// Run the same evidence reader as the pre-PR check. A passing requirements
// table alone cannot override a failed build, missing report or linkage check.
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const env = process.env;
const dir = "delivery-evidence";
mkdirSync(dir, { recursive: true });
const issue = env.ISSUE_NUMBER;
const linked = /^[1-9]\d*$/.test(issue ?? "");
const checks = [
  ["PR and issue linkage", env.TRACE_RESULT],
  ["Typecheck, unit tests and RTM", env.UNIT_RESULT],
  ["Browser tests", env.E2E_RESULT],
];
const failures = checks.filter(([, result]) => result !== "success");
const run = linked && spawnSync(process.execPath, [
  fileURLToPath(new URL("./rd-evidence.mjs", import.meta.url)),
  "--issue", issue, "--body", dir+"/issue.md", "--junit", dir+"/unit/unit-junit.xml",
  "--pw-json", dir+"/e2e/playwright-results/results.json", "--counts-out", dir+"/counts.env",
], { encoding:"utf8", maxBuffer: 8*1024*1024 });
const passed = failures.length === 0 && run && run.status === 0;
const rows = [
  "## Delivery traceability · " + (passed ? "PASS" : "BLOCKED"),
  "",
  "PR #"+env.DELIVERY_PR+" · "+(linked ? "Issue #"+issue : "No validated issue"),
  "",
  "PR head `"+env.DELIVERY_HEAD+"` · Tested commit `"+env.GITHUB_SHA+"`",
  "",
  ...failures.map(([name, result]) => "- "+name+" reported "+(result || "no result")+". Check the associated job or step."),
  "",
  run?.stdout?.trim() || "No coverage table available. Check the issue criteria and the unit and browser reports.",
  "",
];
const report = rows.join("\n");
writeFileSync(dir+"/requirements.md", report);
if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, report);
if (run?.stderr) process.stderr.write(run.stderr);
if (!passed) process.exitCode = 1;
