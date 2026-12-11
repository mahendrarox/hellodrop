/**
 * Issue #144 - the RD-evidence check runs as its OWN command in Claude's
 * validation sequence; `validate:prepr` is never edited.
 *
 * The RD-01/02/04/05 tests execute `scripts/claude-validate-rd.mjs` as a real
 * subprocess against fixture reports. They do not import a helper.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../..");
const CMD = join(ROOT, "scripts/claude-validate-rd.mjs");
const EVIDENCE = join(ROOT, "scripts/rd-evidence.mjs");
const WORKFLOW = readFileSync(join(ROOT, ".github/workflows/claude-task.yml"), "utf8");
const PINNED_GATE = "npm run test && npm run build && npm run test:e2e";

const BODY = [
  "## Acceptance criteria",
  "",
  "- RD-01: first thing",
  "- RD-02: second thing",
  "",
].join("\n");

function junit(titles: string[]): string {
  const cases = titles.map((t) => `<testcase name="${t}" time="0.01"/>`).join("");
  return `<testsuites><testsuite name="s">${cases}</testsuite></testsuites>`;
}

function fixture(titles: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "rdcmd-"));
  writeFileSync(join(dir, "body.md"), BODY);
  writeFileSync(join(dir, "unit.xml"), junit(titles));
  return {
    dir,
    args: ["--body", join(dir, "body.md"), "--junit", join(dir, "unit.xml"), "--pw-json", join(dir, "none.json")],
  };
}

function exec(args: string[], env: Record<string, string> = {}) {
  const e = { ...process.env, ...env };
  delete e.ISSUE_NUMBER;
  Object.assign(e, env);
  const r = spawnSync(process.execPath, [CMD, ...args], { encoding: "utf8", env: e, cwd: tmpdir() });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}

describe("claude validation RD check (#144)", () => {
  it("[#144 RD-01] runs the RD-evidence check for the running issue and passes a correctly tagged fixture", () => {
    const f = fixture(["[#144 RD-01] one", "[#144 RD-02] two"]);
    const r = exec(["--issue", "144", ...f.args]);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /RD-01/);
    assert.match(r.out, /RD-02/);
    assert.match(r.out, /PASS/);
  });

  it("[#144 RD-01] is a package script and the Claude instructions invoke it with the running issue number", () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
    assert.equal(pkg.scripts["validate:rd"], "node scripts/claude-validate-rd.mjs");
    assert.match(WORKFLOW, /ISSUE_NUMBER=\$\{\{ steps\.preflight\.outputs\.issue_number \}\} npm run validate:rd/);
  });

  it("[#144 RD-02] a missing tag fails and names the criterion with no test", () => {
    const f = fixture(["[#144 RD-01] one"]);
    const r = exec(["--issue", "144", ...f.args]);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /RD-02 \(NO TEST\)/);
    assert.doesNotMatch(r.out, /RD-01 \(/);
  });

  it("[#144 RD-02] a wrong issue number in the tag fails and names the criteria", () => {
    const f = fixture(["[#143 RD-01] one", "[#143 RD-02] two"]);
    const r = exec(["--issue", "144", ...f.args]);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /RD-01 \(NO TEST\)/);
    assert.match(r.out, /RD-02 \(NO TEST\)/);
  });

  it("[#144 RD-02] an unreadable issue body fails closed", () => {
    const f = fixture(["[#144 RD-01] one"]);
    const r = exec(["--issue", "144", "--body", join(f.dir, "nope.md"), "--junit", join(f.dir, "unit.xml")]);
    assert.equal(r.code, 1, r.out);
  });

  it("[#144 RD-03] the pre-PR gate still runs rd-evidence for the running issue and refuses to publish when it fails", () => {
    const i = WORKFLOW.indexOf('if ! table="$(node scripts/rd-evidence.mjs "${rd_args[@]}")"; then');
    assert.ok(i > 0, "publish step must run rd-evidence.mjs");
    assert.match(WORKFLOW.slice(i, i + 400), /No pull request is opened\."\n\s+exit 1/);
    assert.match(WORKFLOW, /rd_args=\(--issue "\$ISSUE_NUMBER"/);
  });

  it("[#144 RD-03] rd-evidence itself exits non-zero when a criterion has no passing tagged test (fail closed)", () => {
    const f = fixture(["[#144 RD-01] one", "[#139 RD-02] wrong issue"]);
    const r = spawnSync(process.execPath, [EVIDENCE, "--issue", "144", "--body", join(f.dir, "body.md"), "--junit", join(f.dir, "unit.xml")], { encoding: "utf8" });
    assert.equal(r.status, 1);
    assert.match(r.stdout, /\| RD-02 \|.*NO TEST/);
  });

  it("[#144 RD-04] without an issue number the check is skipped and does not false-fail", () => {
    const r = exec([]);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /skipped/);
  });

  it("[#144 RD-05] the validate:prepr definition is unchanged and equals the string the workflow pins", () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
    assert.equal(pkg.scripts["validate:prepr"], PINNED_GATE);
    assert.ok(WORKFLOW.includes(`want='${PINNED_GATE}'`), "workflow tamper guard pins the same string");
  });
});
