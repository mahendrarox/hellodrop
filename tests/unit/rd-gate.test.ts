/**
 * Issue #139 - the RD-evidence check runs inside the pre-PR gate, so a
 * missing/mis-tagged test fails while Claude is still running and can repair.
 *
 * The real gate script is lifted out of claude-task.yml and run against
 * stubbed npm / git / npx, as prepr-gate.test.ts does.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, copyFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../..");
const WORKFLOW = readFileSync(join(ROOT, ".github/workflows/claude-task.yml"), "utf8");
const GATE_CMD = "npm run test && npm run build && npm run test:e2e";
const SHA = "a1b2c3d4".repeat(5);

/** The `run:` script of the named step. */
function stepScript(name: string): string {
  const lines = WORKFLOW.split("\n");
  const start = lines.findIndex((l) => l.trim() === `- name: ${name}`);
  assert.ok(start >= 0, `step ${name} not found`);
  const r = lines.findIndex((l, i) => i > start && /^ {8}run: \|-?$/.test(l));
  const out: string[] = [];
  for (let i = r + 1; i < lines.length; i++) {
    if (lines[i].trim() !== "" && !lines[i].startsWith(" ".repeat(10))) break;
    out.push(lines[i].trim() === "" ? "" : lines[i].slice(10));
  }
  return out.join("\n");
}

const junit = (names: string[]) =>
  `<testsuites><testsuite>${names.map((n) => `<testcase name="${n}" classname="t"/>`).join("")}</testsuite></testsuites>`;

function runGate(opts: { issue?: string; body?: string; tests: string[] }) {
  const dir = mkdtempSync(join(tmpdir(), "rdgate-"));
  const bin = join(dir, "bin");
  const tmp = join(dir, "tmp");
  mkdirSync(bin, { recursive: true });
  mkdirSync(join(dir, "scripts"), { recursive: true });
  mkdirSync(join(dir, "test-reports"), { recursive: true });
  mkdirSync(join(tmp, "evidence"), { recursive: true });
  copyFileSync(join(ROOT, "scripts/rd-evidence.mjs"), join(dir, "scripts/rd-evidence.mjs"));
  writeFileSync(join(dir, "package.json"), JSON.stringify({ scripts: { "validate:prepr": GATE_CMD } }));
  writeFileSync(join(dir, "test-reports/unit-junit.xml"), junit(opts.tests));
  if (opts.body !== undefined) writeFileSync(join(tmp, "evidence/issue-body.md"), opts.body);
  writeFileSync(join(bin, "npm"), "#!/usr/bin/env bash\nexit 0\n");
  writeFileSync(join(bin, "npx"), "#!/usr/bin/env bash\nexit 0\n");
  writeFileSync(join(bin, "git"), `#!/usr/bin/env bash\n[ "$1 $2" = "rev-parse HEAD" ] && echo ${SHA}\nexit 0\n`);
  for (const f of ["npm", "npx", "git"]) chmodSync(join(bin, f), 0o755);
  writeFileSync(join(dir, "step.sh"), stepScript("Run the pre-PR gate"));
  const outFile = join(dir, "out");
  writeFileSync(outFile, "");
  const env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    GITHUB_OUTPUT: outFile,
    RUNNER_TEMP: tmp,
    BRANCH_FOUND: "true",
  };
  delete (env as Record<string, string | undefined>).ISSUE_NUMBER;
  if (opts.issue) (env as Record<string, string | undefined>).ISSUE_NUMBER = opts.issue;
  const r = spawnSync("bash", [join(dir, "step.sh")], { cwd: dir, encoding: "utf8", env });
  const outputs: Record<string, string> = {};
  for (const l of readFileSync(outFile, "utf8").split("\n")) {
    const i = l.indexOf("=");
    if (i > 0) outputs[l.slice(0, i)] = l.slice(i + 1);
  }
  return { outputs, out: `${r.stdout}${r.stderr}` };
}

const BODY = "- RD-01: first thing\n- RD-02: second thing\n";

describe("Issue #139: RD-evidence check inside the pre-PR gate", () => {
  it("[#139 RD-01] the gate runs rd-evidence for the running issue, before the publish job", () => {
    const gate = stepScript("Run the pre-PR gate");
    assert.match(gate, /node scripts\/rd-evidence\.mjs/);
    assert.match(gate, /--issue "\$ISSUE_NUMBER"/);
    assert.match(WORKFLOW, /ISSUE_NUMBER: \$\{\{ steps\.preflight\.outputs\.issue_number \}\}\n\s+CI: "true"/);
    assert.ok(WORKFLOW.indexOf("scripts/rd-evidence.mjs") < WORKFLOW.indexOf("\n  publish:"));
  });

  it("[#139 RD-01] the gate fails when a criterion has no passing tagged test", () => {
    const r = runGate({ issue: "139", body: BODY, tests: ["[#139 RD-01] only one"] });
    assert.equal(r.outputs.validation, "failed");
    assert.equal(r.outputs.validated_sha, undefined);
  });

  it("[#139 RD-01] the gate credits the RUNNING issue's tag, not another issue's", () => {
    const r = runGate({ issue: "137", body: BODY, tests: ["[#135 RD-01] a", "[#135 RD-02] b"] });
    assert.equal(r.outputs.validation, "failed");
  });

  it("[#139 RD-01] correctly tagged tests pass the gate, and no issue number skips the check", () => {
    const ok = runGate({ issue: "139", body: BODY, tests: ["[#139 RD-01] a", "[#139 RD-02] b"] });
    assert.equal(ok.outputs.validation, "passed");
    const local = runGate({ body: BODY, tests: ["unrelated"] });
    assert.equal(local.outputs.validation, "passed");
  });

  it("[#139 RD-02] a failed check never yields the passed result the publish job requires", () => {
    const r = runGate({ issue: "139", body: BODY, tests: [] });
    assert.notEqual(r.outputs.validation, "passed");
    assert.equal(r.outputs.validated_sha, undefined);
    const publish = WORKFLOW.slice(WORKFLOW.indexOf("\n  publish:"));
    assert.match(publish, /needs\.[a-z-]+\.outputs\.validation == 'passed'|VALIDATION/);
  });

  it("[#139 RD-02] an unreadable Issue body fails closed", () => {
    const r = runGate({ issue: "139", tests: ["[#139 RD-01] a", "[#139 RD-02] b"] });
    assert.equal(r.outputs.validation, "failed");
  });

  it("[#139 RD-03] the failure output names the criterion with no test", () => {
    const r = runGate({ issue: "139", body: BODY, tests: ["[#139 RD-01] a"] });
    assert.match(r.out, /RD-02[^\n]*no test found/);
    assert.match(r.out, /NO TEST/);
    assert.match(r.out, /::error::RD-evidence check failed/);
  });
});
