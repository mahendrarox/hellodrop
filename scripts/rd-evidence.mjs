#!/usr/bin/env node
/**
 * Issue-level traceability: acceptance criterion (RD-NN) -> test -> result.
 *
 *   node scripts/rd-evidence.mjs --issue 20 --body issue-body.md \
 *     --junit test-results/unit-junit.xml \
 *     [--pw-json playwright-results/results.json] [--counts-out counts.env]
 *
 * Reads the Issue's acceptance criteria (lines like `- RD-01: ...`) and the
 * STRUCTURED TEST REPORTS the runners write. A test belongs to a criterion
 * when its title carries the tag `[#<issue> RD-NN]`. Prints a Markdown table,
 * and exits 1 if any criterion has no passing test or has a failing one.
 *
 * WHY REPORTS AND NOT THE LOG. An earlier version scanned the validation log
 * for lines beginning `✔` or `ok N -` that contained the tag. Branch code
 * could simply print
 *
 *     ✔ [#20 RD-06] claimed test
 *
 * without defining or executing any such test, and the criterion read PASS.
 * A JUnit or Playwright report is written by the runner from the cases it
 * actually collected and ran, so a line of ordinary stdout cannot forge a
 * test case. Nothing here reads the log.
 *
 * A SKIPPED test never counts as passing: `test.fixme` is how this repository
 * records work that is not done, and it must not satisfy a criterion.
 *
 * Extends the spec-level UC traceability (`rtm.mjs`); does not replace it.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const arg = (n) => {
  const i = process.argv.indexOf(`--${n}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const issue = arg("issue");
const bodyFile = arg("body");
const junitFile = arg("junit");
const pwFile = arg("pw-json");
const countsOut = arg("counts-out");

if (!issue || !bodyFile || !junitFile) {
  console.error(
    "usage: rd-evidence.mjs --issue N --body FILE --junit FILE [--pw-json FILE] [--counts-out FILE]",
  );
  process.exit(2);
}

/* ------------------------------------------------------------------ *
 * Report parsing
 * ------------------------------------------------------------------ */

const unescapeXml = (s) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, "&");

/** Test cases from a JUnit XML report: [{ name, status: pass|fail|skip }]. */
function parseJUnit(xml) {
  const cases = [];
  // Self-closing <testcase .../>, or <testcase ...>children</testcase>.
  const re = /<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g;
  let m;
  while ((m = re.exec(xml)) !== null) {
    const attrs = m[1];
    const inner = m[2] ?? "";
    const nm = /\bname="([^"]*)"/.exec(attrs);
    if (!nm) continue;
    let status = "pass";
    if (/<(?:failure|error)\b/.test(inner)) status = "fail";
    else if (/<skipped\b/.test(inner)) status = "skip";
    cases.push({ name: unescapeXml(nm[1]), status });
  }
  return cases;
}

/** Test cases from Playwright's JSON report. */
function parsePlaywright(json) {
  const cases = [];
  const walk = (suites) => {
    for (const s of suites ?? []) {
      for (const spec of s.specs ?? []) {
        for (const t of spec.tests ?? []) {
          // An expected failure is not evidence of a working requirement.
          // Keep the project name so mobile and desktop cannot hide each other.
          let status = "skip";
          if (t.status === "unexpected") status = "fail";
          else if (["expected","flaky"].includes(t.status) &&
              (t.expectedStatus ?? "passed") === "passed" &&
              (!t.results || t.results.at(-1)?.status === "passed")) status = "pass";
          cases.push({ name: String(spec.title ?? "") + (t.projectName ? " ("+t.projectName+")" : ""), status });
        }
      }
      walk(s.suites);
    }
  };
  walk(json?.suites);
  return cases;
}

function readReport(file, kind) {
  if (!existsSync(file)) {
    console.error(`${kind} report not found: ${file}`);
    return null;
  }
  const raw = readFileSync(file, "utf8");
  try {
    return kind === "junit" ? parseJUnit(raw) : parsePlaywright(JSON.parse(raw));
  } catch (e) {
    console.error(`${kind} report could not be parsed (${file}): ${e.message}`);
    return null;
  }
}

/* ------------------------------------------------------------------ *
 * Criteria
 * ------------------------------------------------------------------ */

const body = readFileSync(bodyFile, "utf8");
const criteria = [];
const seen = new Set();
for (const line of body.split(/\r?\n/)) {
  if (!/^\s*(?:[-*]\s*)?RD-/i.test(line)) continue;
  const m = /^\s*[-*]\s*(RD-\d{2,})\s*:\s*(\S.*)$/.exec(line);
  if (!m || seen.has(m[1])) {
    console.error("Malformed, empty or duplicate criterion. Use unique lines like - RD-01: expected behavior");
    process.exit(1);
  }
  seen.add(m[1]);
  criteria.push({id:m[1],text:m[2].trim()});
}
if (criteria.length === 0) {
  console.error("No RD-NN acceptance criteria found in the Issue body.");
  process.exit(1);
}

const unit = readReport(junitFile, "junit");
if (unit === null) {
  console.error("Without the unit test report there is no evidence to check.");
  process.exit(1);
}
// Playwright is optional: a run whose criteria are all proven by unit tests
// still has complete evidence. A path that WAS given but cannot be read is an
// error, not an absence.
let e2e = [];
if (pwFile) {
  const parsed = readReport(pwFile, "playwright");
  if (parsed === null) process.exit(1);
  e2e = parsed;
}

const all = [...unit, ...e2e];
// Escape untrusted issue text and test names before rendering in Markdown.
const cell = value => value.replace(/[\r\n]+/g, " ").replace(/&/g, "&amp;")
  .replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/\|/g,"&#124;")
  .replace(/`/g,"&#96;").replace(/\[/g,"&#91;").replace(/\]/g,"&#93;");

/* ------------------------------------------------------------------ *
 * The table
 * ------------------------------------------------------------------ */

const tag = (id) => `[#${issue} ${id}]`;
const strip = (t) => t.replace(/\s*\(\d+(?:\.\d+)?ms\)\s*$/, "").trim();

let bad = false;
const rows = ["| Criterion | What it requires | Test evidence | Result |", "|---|---|---|---|"];
for (const c of criteria) {
  const pass = new Set();
  const fail = new Set();
  const skip = new Set();
  for (const tc of all) {
    if (!tc.name.includes(tag(c.id))) continue;
    const name = strip(tc.name);
    if (tc.status === "fail") fail.add(name);
    else if (tc.status === "skip") skip.add(name);
    else pass.add(name);
  }
  const ok = pass.size > 0 && fail.size === 0;
  if (!ok) bad = true;
  const label = (set, suffix) => [...set].map((t) => `\`${t.replace(/[\r\n]+/g, " ").replace(/\|/g, "\\|").replace(/`/g, "ˋ")}\`${suffix}`);
  const names = [
    ...label(pass, ""),
    ...label(fail, " **(failing)**"),
    ...label(skip, " _(skipped)_"),
  ].join("<br>");
  const result = fail.size ? "FAIL" : pass.size ? "PASS" : skip.size ? "SKIPPED ONLY" : "NO TEST";
  rows.push(
    `| ${c.id} | ${cell(c.text)} | ${names || "_no test found_"} | ${result} |`,
  );
}
console.log(rows.join("\n"));

/* ------------------------------------------------------------------ *
 * Counts for the pull request's summary, taken from the same reports so
 * that nothing in the pull request body comes from forgeable stdout.
 * ------------------------------------------------------------------ */

if (countsOut) {
  const tally = (cases, status) => cases.filter((t) => t.status === status).length;
  writeFileSync(
    countsOut,
    [
      `UNIT_PASS=${tally(unit, "pass")}`,
      `UNIT_FAIL=${tally(unit, "fail")}`,
      `UNIT_SKIP=${tally(unit, "skip")}`,
      `E2E_PASS=${tally(e2e, "pass")}`,
      `E2E_FAIL=${tally(e2e, "fail")}`,
      `E2E_SKIP=${tally(e2e, "skip")}`,
      "",
    ].join("\n"),
  );
}

process.exit(bad ? 1 : 0);
