/**
 * Issue #143 - the RD-evidence check runs in Claude's own validation path
 * (`npm run validate:prepr` -> `validate:rd`), so a bad tag fails where
 * Claude can repair it. These tests EXECUTE scripts/validate-rd.mjs and the
 * publish job's shell against fixtures.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../..");
const SCRIPT = join(ROOT, "scripts/validate-rd.mjs");
const BODY = "## Acceptance criteria\n\n- RD-01: first thing\n- RD-02: second thing\n";

function junit(names: string[], skipped: string[] = []): string {
  const cases = names.map((n) => `<testcase name="${n}" classname="t"/>`);
  const sk = skipped.map((n) => `<testcase name="${n}"><skipped/></testcase>`);
  return `<testsuites><testsuite name="x">${[...cases, ...sk].join("")}</testsuite></testsuites>`;
}

function run(opts: { issue?: string; body?: string | null; xml?: string }) {
  const dir = mkdtempSync(join(tmpdir(), "vrd-"));
  const bodyFile = join(dir, "body.md");
  const junitFile = join(dir, "junit.xml");
  if (opts.body !== null) writeFileSync(bodyFile, opts.body ?? BODY);
  writeFileSync(junitFile, opts.xml ?? junit([]));
  const env: Record<string, string | undefined> = {
    PATH: process.env.PATH ?? "",
    RD_JUNIT: junitFile,
    RD_PW_JSON: join(dir, "none.json"),
    RD_ISSUE_BODY_FILE: bodyFile,
  };
  if (opts.issue !== undefined) env.RD_ISSUE_NUMBER = opts.issue;
  const r = spawnSync(process.execPath, [SCRIPT], { env: env as NodeJS.ProcessEnv, encoding: "utf8", cwd: dir });
  return { status: r.status, out: `${r.stdout}\n${r.stderr}` };
}

describe("Claude's validation path runs the RD-evidence check (#143)", () => {
  it("[#143 RD-01] validate:prepr ends with the RD check, which runs for the running issue", () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
    const steps = pkg.scripts["validate:prepr"].split("&&").map((s: string) => s.trim());
    assert.equal(steps.at(-1), "npm run validate:rd");
    assert.ok(steps.indexOf("npm run test:e2e") < steps.indexOf("npm run validate:rd"));
    assert.equal(pkg.scripts["validate:rd"], "node scripts/validate-rd.mjs");

    const ok = run({ issue: "143", xml: junit(["[#143 RD-01] a", "[#143 RD-02] b"]) });
    assert.equal(ok.status, 0, ok.out);
    assert.match(ok.out, /RD evidence check passed for issue #143/);

    const wf = readFileSync(join(ROOT, ".github/workflows/claude-task.yml"), "utf8");
    assert.match(wf, /RD_ISSUE_NUMBER=\$\{\{ steps\.preflight\.outputs\.issue_number \}\} npm run validate:prepr/);
    assert.match(wf, /want='npm run test && npm run build && npm run test:e2e && npm run validate:rd'/);
  });

  it("[#143 RD-02] a missing or wrong tag fails validation and names the criterion", () => {
    const missing = run({ issue: "143", xml: junit(["[#143 RD-01] a"]) });
    assert.equal(missing.status, 1);
    assert.match(missing.out, /FAILED for issue #143/);
    assert.match(missing.out, /for: RD-02\b/);
    assert.doesNotMatch(missing.out, /for: RD-01/);

    const wrongIssue = run({ issue: "143", xml: junit(["[#139 RD-01] a", "[#143 RD-02] b"]) });
    assert.equal(wrongIssue.status, 1);
    assert.match(wrongIssue.out, /for: RD-01\b/);

    const skippedOnly = run({ issue: "143", xml: junit(["[#143 RD-01] a"], ["[#143 RD-02] b"]) });
    assert.equal(skippedOnly.status, 1);
    assert.match(skippedOnly.out, /for: RD-02\b/);
  });

  it("[#143 RD-02] an unreadable issue body fails closed", () => {
    const r = run({ issue: "143", body: null, xml: junit(["[#143 RD-01] a"]) });
    assert.equal(r.status, 1);
    assert.match(r.out, /body file not found/);
  });

  it("[#143 RD-03] the publish job still runs the RD check and refuses to open a PR when it fails", () => {
    const wf = readFileSync(join(ROOT, ".github/workflows/claude-task.yml"), "utf8");
    assert.match(wf, /node scripts\/rd-evidence\.mjs "\$\{rd_args\[@\]\}"/);
    assert.match(wf, /Not every RD criterion has a passing test\. No pull request is opened\."\n\s+exit 1/);
    assert.ok(
      wf.indexOf('node scripts/rd-evidence.mjs "${rd_args[@]}"') < wf.indexOf("gh pr create --repo"),
      "the RD check must come before the pull request is created",
    );
  });

  it("[#143 RD-04] a local run without an issue number skips the check without failing", () => {
    const r = run({ xml: junit([]) });
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /skipped/);
  });
});
