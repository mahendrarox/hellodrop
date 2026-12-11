/**
 * Issue #20 - shift-left pre-PR quality gate.
 *
 * Each acceptance criterion RD-01..RD-06 is proven by at least one test whose
 * title carries `[#20 RD-NN]`; scripts/rd-evidence.mjs reads those tags back
 * out of the validation log to build the PR's evidence table.
 *
 * The real `run:` scripts are lifted out of claude-task.yml and run against
 * stubbed `gh`, `npm` and `npx`, so the shell that ships is the shell tested.
 */
import { describe, it, before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, copyFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../..");
const WORKFLOW = join(ROOT, ".github/workflows/claude-task.yml");
const CI = join(ROOT, ".github/workflows/ci.yml");
const GH_STUB = join(ROOT, "tests/workflow/gh-stub.sh");
const EXPECTED_GATE = "npm run test && npm run build && npm run test:e2e && npm run validate:rd";
// The commit the gate validates. Everything downstream is pinned to it.
const VALIDATED = "a1b2c3d4".repeat(5);
const UC568_SPEC = "tests/e2e/uc568-claim-interactive-budget.spec.ts";
const UC568_TEST = "test_uc568_claim_interactive_within_2s_on_throttled_4g";

let text: string;
const steps = new Map<string, string>();

function extract(src: string): void {
  const lines = src.split("\n");
  let name: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    const m = /^ {6}- name: (.+)$/.exec(lines[i]);
    if (m) {
      name = m[1].trim();
      continue;
    }
    if (!/^ {8}run: \|-?$/.test(lines[i]) || name === null) continue;
    const body: string[] = [];
    let j = i + 1;
    for (; j < lines.length; j++) {
      if (lines[j].trim() === "") {
        body.push("");
        continue;
      }
      if (!lines[j].startsWith(" ".repeat(10))) break;
      body.push(lines[j].slice(10));
    }
    steps.set(name, body.join("\n"));
    i = j - 1;
  }
}

/** The jobs of the workflow, each with the text of its `permissions:` block. */
function jobs(): Record<string, { text: string; perms: Record<string, string> }> {
  const after = text.slice(text.indexOf("\njobs:\n") + 6);
  const out: Record<string, { text: string; perms: Record<string, string> }> = {};
  const parts = after.split(/^  ([a-z][a-z-]*):\s*$/m);
  for (let i = 1; i < parts.length; i += 2) {
    const body = parts[i + 1];
    const perms: Record<string, string> = {};
    const pm = /^ {4}permissions:\n((?: {6}[^\n]*\n)+)/m.exec(body);
    for (const line of (pm?.[1] ?? "").split("\n")) {
      const k = /^ {6}([a-z-]+): ([a-z]+)/.exec(line);
      if (k) perms[k[1]] = k[2];
    }
    out[parts[i]] = { text: body, perms };
  }
  return out;
}

before(() => {
  text = readFileSync(WORKFLOW, "utf8");
  extract(text);
});

interface Run {
  code: number;
  out: string;
  ghLog: string;
  outputs: Record<string, string>;
  dir: string;
}

/** Run a lifted step in a scratch dir with stub gh / npm / npx. */
function run(
  name: string,
  env: Record<string, string>,
  opts: {
    dir?: string;
    npmFailsFirst?: boolean;
    npmFails?: boolean;
    pkgScript?: string;
    issueBody?: string;
    existingPr?: string;
    headSha?: string;
    remoteSha?: string;
    noJunit?: boolean;
  } = {},
): Run {
  const dir = opts.dir ?? mkdtempSync(join(tmpdir(), "prepr-"));
  const bin = join(dir, "bin");
  mkdirSync(bin, { recursive: true });
  mkdirSync(join(dir, "scripts"), { recursive: true });
  mkdirSync(join(dir, "fx"), { recursive: true });
  copyFileSync(join(ROOT, "scripts/rd-evidence.mjs"), join(dir, "scripts/rd-evidence.mjs"));
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ scripts: { "validate:prepr": opts.pkgScript ?? EXPECTED_GATE } }),
  );
  writeFileSync(join(dir, "issue-body.md.src"), opts.issueBody ?? "");
  writeFileSync(join(dir, "fx/existing-pr"), opts.existingPr ?? "");
  // `git rev-parse HEAD` in the gate, and the branch tip the publisher
  // re-checks against it. Equal by default: the happy path.
  writeFileSync(join(dir, "fx/head-sha"), `${opts.headSha ?? VALIDATED}\n`);
  writeFileSync(join(dir, "fx/remote-sha"), `${opts.remoteSha ?? VALIDATED}\n`);
  copyFileSync(join(ROOT, "scripts/uc568-fixme-state.mjs"), join(dir, "scripts/uc568-fixme-state.mjs"));
  // The gate refuses to publish a pass with no unit report, so one exists
  // unless a test is asking what happens when it does not.
  if (!opts.noJunit) {
    mkdirSync(join(dir, "test-reports"), { recursive: true });
    writeFileSync(join(dir, "test-reports/unit-junit.xml"), junitXml([{ name: "a test" }]));
  }

  // Our own gh stub for the publish step; the shared one lacks `pr create`.
  writeFileSync(
    join(bin, "gh"),
    `#!/usr/bin/env bash
echo "$*" >> "$GH_LOG"
case "$1 $2" in
  "pr list") cat "$GH_FX/existing-pr"; exit 0 ;;
  "issue view") cat "$GH_DIR/issue-body.md.src"; exit 0 ;;
  "pr create")
    while [ $# -gt 0 ]; do [ "$1" = "--body-file" ] && cp "$2" "$GH_DIR/created-body.md"; shift; done
    exit 0 ;;
  "api repos/owner/repo/branches/"*) cat "$GH_FX/remote-sha"; exit 0 ;;
  "api repos/owner/repo/commits/"*) printf 'Add the pre-PR gate\\n\\nThe PR is only opened once the checks pass.\\n'; exit 0 ;;
esac
case "$1" in api) printf 'Add the pre-PR gate\\n\\nThe PR is only opened once the checks pass.\\n'; exit 0 ;; esac
echo "stub: unhandled gh $*" >&2; exit 1
`,
  );
  // npm: "ci" always works; validate:prepr obeys the scenario.
  writeFileSync(
    join(bin, "npm"),
    `#!/usr/bin/env bash
echo "npm $*" >> "$GH_LOG"
if [ "$1 $2" = "run validate:prepr" ]; then
  ${opts.npmFails ? `echo "✖ a deliberately failing test"; exit 1` : ""}
  ${
    opts.npmFailsFirst
      ? `if [ ! -f "$GH_DIR/repaired" ]; then echo "✖ a repairable defect"; exit 1; fi`
      : ""
  }
  echo "✔ fine"; exit 0
fi
exit 0
`,
  );
  writeFileSync(join(bin, "npx"), "#!/usr/bin/env bash\nexit 0\n");
  // The gate pins the commit it validates, so it needs a HEAD to read.
  writeFileSync(
    join(bin, "git"),
    `#!/usr/bin/env bash
if [ "$1 $2" = "rev-parse HEAD" ]; then cat "$GH_FX/head-sha"; exit 0; fi
exit 0
`,
  );
  for (const f of ["gh", "npm", "npx", "git"]) chmodSync(join(bin, f), 0o755);

  const script = join(dir, "step.sh");
  writeFileSync(script, steps.get(name) ?? "");
  const outFile = join(dir, "github_output");
  writeFileSync(outFile, "");
  const ghLog = join(dir, "gh.log");
  writeFileSync(ghLog, "");
  mkdirSync(join(dir, "tmp"), { recursive: true });

  const r = spawnSync("bash", [script], {
    cwd: dir,
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH ?? ""}`,
      GH_LOG: ghLog,
      GH_FX: join(dir, "fx"),
      GH_DIR: dir,
      GITHUB_OUTPUT: outFile,
      RUNNER_TEMP: join(dir, "tmp"),
      REPO: "owner/repo",
      RUN_URL: "http://run",
      ...env,
    },
  });
  const outputs: Record<string, string> = {};
  for (const line of readFileSync(outFile, "utf8").split("\n")) {
    const eq = line.indexOf("=");
    if (eq > 0) outputs[line.slice(0, eq)] = line.slice(eq + 1);
  }
  return { code: r.status ?? 1, out: `${r.stdout}${r.stderr}`, ghLog: readFileSync(ghLog, "utf8"), outputs, dir };
}

const BODY = [
  "- RD-01: A deliberately failing test prevents PR creation.",
  "- RD-02: A repairable defect is fixed before the PR is opened.",
].join("\n");
/* ------------------------------------------------------------------ *
 * Structured reports.
 *
 * Issue #20 review, defect 3: evidence used to be scraped out of the
 * validation log, so a branch could print a tick-prefixed line naming a
 * criterion and have it read as a passing test. The evidence now comes from
 * the runners' own reports, and these builders produce those.
 * ------------------------------------------------------------------ */

interface Case {
  name: string;
  status?: "pass" | "fail" | "skip";
}

const xmlAttr = (t: string) =>
  t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function junitXml(cases: Case[]): string {
  const body = cases
    .map((c) => {
      const nm = xmlAttr(c.name);
      if (c.status === "fail") return `<testcase name="${nm}" classname="t"><failure message="x"/></testcase>`;
      if (c.status === "skip") return `<testcase name="${nm}" classname="t"><skipped/></testcase>`;
      return `<testcase name="${nm}" classname="t"/>`;
    })
    .join("\n");
  return `<?xml version="1.0" encoding="utf-8"?>\n<testsuites><testsuite name="s" tests="${cases.length}">\n${body}\n</testsuite></testsuites>\n`;
}

function pwJson(cases: Case[]): string {
  return JSON.stringify({
    suites: [
      {
        title: "e2e",
        specs: cases.map((c) => ({
          title: c.name,
          ok: c.status !== "fail",
          tests: [
            { status: c.status === "fail" ? "unexpected" : c.status === "skip" ? "skipped" : "expected" },
          ],
        })),
      },
    ],
  });
}

/** Real unit test cases proving the given criteria. */
const goodCases = (ids: string[]): Case[] => ids.map((id) => ({ name: `[#20 ${id}] some proving test` }));
/** The default E2E shape: six passing, four skipped (the UC-568 family). */
const defaultE2e = (): Case[] => [
  ...Array.from({ length: 6 }, (_, i) => ({ name: `e2e passing ${i}` }) as Case),
  ...Array.from({ length: 4 }, (_, i) => ({ name: `e2e skipped ${i}`, status: "skip" }) as Case),
];

function publishEnv(dir: string, validation: string, over: Record<string, string> = {}): Record<string, string> {
  return {
    GH_TOKEN: "stub",
    ISSUE_NUMBER: "20",
    EXPECTED_BRANCH: "claude/issue-20-run-1-1",
    VALIDATION: validation,
    VALIDATED_SHA: VALIDATED,
    RECOVERY: "false",
    EVIDENCE_LOG: join(dir, "validation.log"),
    UNIT_JUNIT: join(dir, "unit-junit.xml"),
    PW_JSON: join(dir, "pw-results.json"),
    BRANCH_DIR: join(dir, "branch"),
    ...over,
  };
}

interface PublishOpts extends Omit<Parameters<typeof run>[2] & object, "dir"> {
  e2e?: Case[];
  /** Extra files under the branch's tests/e2e, as path -> contents. */
  extraE2e?: Record<string, string>;
  /** Drop the fixme from the named UC-568 test. */
  uc568Fixed?: boolean;
  /** A log that CLAIMS passing tests which no report contains. */
  forgedLog?: string;
  env?: Record<string, string>;
}

function runPublish(validation: string, cases: Case[], extra: PublishOpts = {}): Run {
  const { e2e, extraE2e, uc568Fixed, forgedLog, env, ...runOpts } = extra;
  const dir = mkdtempSync(join(tmpdir(), "prepr-"));
  writeFileSync(join(dir, "validation.log"), forgedLog ?? "(validation output)\n");
  writeFileSync(join(dir, "unit-junit.xml"), junitXml(cases));
  writeFileSync(join(dir, "pw-results.json"), pwJson(e2e ?? defaultE2e()));
  mkdirSync(join(dir, "branch/tests/e2e"), { recursive: true });
  // The real UC-568 spec's shape: the named test, carrying the fixme.
  writeFileSync(
    join(dir, `branch/${UC568_SPEC}`),
    [
      'test.describe("§50 / UC-568 — claim interactive within budget", () => {',
      `  test("${UC568_TEST}", async ({ page }) => {`,
      ...(uc568Fixed ? [] : ['    test.fixme(true, "the claim surface does not exist yet");']),
      "    await page.goto(\"/\");",
      "  });",
      "});",
      "",
    ].join("\n"),
  );
  for (const [rel, body] of Object.entries(extraE2e ?? {})) {
    writeFileSync(join(dir, "branch/tests/e2e", rel), body);
  }
  return run("Open the pull request", publishEnv(dir, validation, env), {
    dir,
    issueBody: BODY,
    ...runOpts,
  });
}

describe("Issue #20: scope", () => {
  it("validate:prepr is exactly test + build + e2e, with no lint step", () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
    assert.equal(pkg.scripts["validate:prepr"], EXPECTED_GATE);
    assert.equal(pkg.scripts.lint, undefined);
  });

  it("the gate refuses a branch that rewrote validate:prepr", () => {
    const r = run(
      "Run the pre-PR gate",
      { BRANCH_FOUND: "true" },
      { pkgScript: "echo pass" },
    );
    assert.equal(r.outputs.validation, "failed");
    assert.doesNotMatch(r.ghLog, /run validate:prepr/);
  });
});

describe("Issue #20: the gate stops a bad branch from becoming a PR", () => {
  it("[#20 RD-01] a deliberately failing test prevents PR creation (negative control)", () => {
    const gate = run("Run the pre-PR gate", { BRANCH_FOUND: "true" }, { npmFails: true });
    assert.equal(gate.outputs.validation, "failed");
    const pub = runPublish(gate.outputs.validation, goodCases(["RD-01", "RD-02"]));
    assert.notEqual(pub.code, 0);
    assert.doesNotMatch(pub.ghLog, /pr create/);
  });

  it("[#20 RD-01] a criterion with no passing test also prevents PR creation", () => {
    const pub = runPublish("passed", goodCases(["RD-01"]));
    assert.notEqual(pub.code, 0);
    assert.doesNotMatch(pub.ghLog, /pr create/);
  });

  it("[#20 RD-02] a repairable defect is fixed before the PR is opened", () => {
    const first = run("Run the pre-PR gate", { BRANCH_FOUND: "true" }, { npmFailsFirst: true });
    assert.equal(first.outputs.validation, "failed");
    const refused = runPublish(first.outputs.validation, goodCases(["RD-01", "RD-02"]));
    assert.doesNotMatch(refused.ghLog, /pr create/);

    // The repair lands; the same gate is re-run on the repaired branch.
    writeFileSync(join(first.dir, "repaired"), "");
    const second = run("Run the pre-PR gate", { BRANCH_FOUND: "true" }, { dir: first.dir, npmFailsFirst: true });
    assert.equal(second.outputs.validation, "passed");
    const pub = runPublish(second.outputs.validation, goodCases(["RD-01", "RD-02"]));
    assert.equal(pub.code, 0, pub.out);
    assert.match(pub.ghLog, /pr create/);
  });

  it("[#20 RD-02] Claude is told to repair, capped at 3 attempts per root defect", () => {
    assert.match(text, /npm run validate:prepr/);
    assert.match(text, /at most\s+3 repair attempts/);
    assert.match(text, /Never disable a\s+test or weaken an assertion/);
  });
});

describe("Issue #20: persistent failure blocks the Issue", () => {
  it("[#20 RD-03] an unresolved defect moves the Issue to blocked, never ready-for-review", () => {
    // finalize is exercised end to end in claude-task-workflow.test.ts; here
    // the new refusal is checked directly against the real script.
    const script = steps.get("Verify the result, then release the Issue") ?? "";
    assert.match(script, /"\$\{VALIDATION:-\}" != "passed"/);
    assert.match(script, /fail_task "the pre-PR validation did not pass/);
    const dir = mkdtempSync(join(tmpdir(), "prepr-"));
    const fx = join(dir, "fx");
    mkdirSync(fx);
    writeFileSync(join(dir, "gh.log"), "");
    const body = "task body";
    const rev = execFileSync("sha256sum", { input: body, encoding: "utf8" }).split(" ")[0];
    const spec = "a".repeat(40);
    writeFileSync(join(fx, "body.txt"), body);
    writeFileSync(join(fx, "state.txt"), "OPEN");
    writeFileSync(join(fx, "labels.state"), "approved-task\nbuilding\n");
    writeFileSync(
      join(fx, "comments.txt"),
      `<!-- claude-task run=5 rev=${rev} spec=${spec} branch=b window=1-2 -->\n`,
    );
    writeFileSync(join(fx, "contents.json"), JSON.stringify([{ name: "use-cases-v2-revised.md", sha: spec }]));
    writeFileSync(join(fx, "prs.json"), "[]");
    const bin = join(dir, "bin");
    mkdirSync(bin);
    copyFileSync(GH_STUB, join(bin, "gh"));
    chmodSync(join(bin, "gh"), 0o755);
    writeFileSync(join(dir, "s.sh"), script);
    const r = spawnSync("bash", [join(dir, "s.sh")], {
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        GH_FIXTURE_DIR: fx,
        GH_LOG: join(dir, "gh.log"),
        GITHUB_OUTPUT: join(dir, "out"),
        GITHUB_RUN_ID: "5",
        GH_TOKEN: "stub",
        REPO: "owner/repo",
        RUN_URL: "http://run",
        SPEC_PATH: "docs/use-cases-v2-revised.md",
        ISSUE_NUMBER: "20",
        EXPECTED_REV: rev,
        EXPECTED_SPEC: spec,
        EXPECTED_BRANCH: "b",
        TRUSTED_PR_AUTHORS: "github-actions",
        WINDOW_START: "1",
        WINDOW_END: "2",
        VALIDATION: "failed",
        PUBLISH_RESULT: "skipped",
      },
    });
    assert.equal(r.status, 1);
    const labels = readFileSync(join(fx, "labels.state"), "utf8");
    assert.match(labels, /blocked/);
    assert.doesNotMatch(labels, /ready-for-review|building/);
    assert.match(readFileSync(join(fx, "comments.txt"), "utf8"), /pre-PR validation did not pass/);
  });
});

describe("Issue #20: a successful run opens a PR with evidence", () => {
  it("[#20 RD-04] the PR description carries RD IDs, test results and the known gate holes", () => {
    const pub = runPublish("passed", goodCases(["RD-01", "RD-02"]));
    assert.equal(pub.code, 0, pub.out);
    assert.match(pub.ghLog, /pr create .*--head claude\/issue-20-run-1-1/);
    assert.match(pub.ghLog, /--base main/);
    const body = readFileSync(join(pub.dir, "created-body.md"), "utf8");
    assert.match(body, /\| RD-01 \|.*PASS/);
    assert.match(body, /\| RD-02 \|.*PASS/);
    assert.match(body, /Skipped E2E specs this run: 4/);
    assert.match(body, /UC-568 `test.fixme`: still present/);
    assert.match(body, /The PR is only opened once the checks pass/);
  });

  // Issue #20 review, defect 1. This used to assert exit 0 - that a
  // pre-existing pull request was simply adopted. Claude runs on its own
  // GitHub App token, which the publish job's `pull-requests: write` does
  // not constrain, so Claude can open a pull request on the branch BEFORE
  // the gate runs. Adopting it published unvalidated work.
  it("[#20 RD-06] a FRESH run refuses a pull request that is already open on its branch", () => {
    const pub = runPublish("passed", goodCases(["RD-01", "RD-02"]), { existingPr: "https://x/pull/9" });
    assert.notEqual(pub.code, 0, "a pre-existing PR was adopted by a fresh run");
    assert.doesNotMatch(pub.ghLog, /pr create/);
    assert.match(pub.out, /already open on .* but this is a fresh run/);
  });

  it("[#20 RD-06] a RECOVERY accepts the pull request an earlier attempt opened", () => {
    const pub = runPublish("passed", goodCases(["RD-01", "RD-02"]), {
      existingPr: "https://x/pull/9",
      env: { RECOVERY: "true" },
    });
    assert.equal(pub.code, 0, pub.out);
    assert.doesNotMatch(pub.ghLog, /pr create/);
    assert.match(pub.out, /Recovery: the pull request for .* already exists/);
  });
});

describe("Issue #20: CI and review keep working after the PR", () => {
  it("[#20 RD-05] ci.yml still runs on push and pull_request, with its gate and e2e jobs", () => {
    const ci = readFileSync(CI, "utf8");
    assert.match(ci, /^on:\n {2}push:\n {4}branches: \["\*\*"\]\n {2}pull_request:/m);
    assert.match(ci, /^ {2}gate:/m);
    assert.match(ci, /^ {2}e2e:/m);
  });

  it("[#20 RD-05] finalize accepts the PR the publish job opens", () => {
    // A fresh run trusts ONLY the publisher identity; Claude's identities are
    // accepted while recovering a run from before the publisher existed.
    const fresh = /^\s+TRUSTED_PR_AUTHORS_FRESH: (.+)$/m.exec(text);
    const recov = /^\s+TRUSTED_PR_AUTHORS_RECOVERY: (.+)$/m.exec(text);
    assert.ok(fresh, "TRUSTED_PR_AUTHORS_FRESH is missing");
    assert.ok(recov, "TRUSTED_PR_AUTHORS_RECOVERY is missing");
    assert.deepEqual(fresh[1].trim().split(/\s+/).sort(), ["app/github-actions", "github-actions"]);
    assert.match(recov[1], /app\/claude/);
    // And no single list is used for both, which is what let a fresh run
    // trust Claude.
    assert.doesNotMatch(text, /^\s+TRUSTED_PR_AUTHORS: /m);
  });

  it("[#20 RD-06] finalize picks the trusted list from the trusted recovery output", () => {
    const f = steps.get("Verify the result, then release the Issue") ?? "";
    assert.match(f, /RECOVERY:-false/);
    assert.match(f, /trusted_authors="\$\{TRUSTED_PR_AUTHORS_RECOVERY:-\}"/);
    assert.match(f, /trusted_authors="\$\{TRUSTED_PR_AUTHORS_FRESH:-\}"/);
    // `recovery` is a job output written by Preflight, not by the branch.
    assert.match(text, /recovery: \$\{\{ steps\.preflight\.outputs\.recovery \}\}/);
  });
});

describe("Issue #20: the validated commit is pinned end to end", () => {
  // Issue #20 review, defect 2. The gate validated a checkout made from the
  // branch NAME, which is mutable, and nothing captured or re-checked the
  // commit. A push landing between validation and publication reached the
  // pull request without ever passing the gate.
  it("[#20 RD-01] the gate emits the validated SHA only when validation passes", () => {
    const pass = run("Run the pre-PR gate", { BRANCH_FOUND: "true" });
    assert.equal(pass.outputs.validation, "passed");
    assert.match(pass.outputs.validated_sha ?? "", /^[0-9a-f]{40}$/);

    const fail = run("Run the pre-PR gate", { BRANCH_FOUND: "true" }, { npmFails: true });
    assert.equal(fail.outputs.validation, "failed");
    assert.equal(fail.outputs.validated_sha, undefined, "a failed gate published a validated SHA");
  });

  it("[#20 RD-01] the gate refuses a tree whose commit it cannot read", () => {
    const r = run("Run the pre-PR gate", { BRANCH_FOUND: "true" }, { headSha: "" });
    assert.equal(r.outputs.validation, "failed");
    assert.match(r.out, /Could not read the commit under validation/);
  });

  it("[#20 RD-01] publish refuses when the branch moved after validation", () => {
    const pub = runPublish("passed", goodCases(["RD-01", "RD-02"]), {
      remoteSha: "f".repeat(40),
    });
    assert.notEqual(pub.code, 0, "a post-validation push was published");
    assert.doesNotMatch(pub.ghLog, /pr create/);
    assert.match(pub.out, /now points at .* but .* is the commit that passed the gate/);
  });

  it("[#20 RD-01] publish refuses when no validated commit was recorded", () => {
    const pub = runPublish("passed", goodCases(["RD-01", "RD-02"]), { env: { VALIDATED_SHA: "" } });
    assert.notEqual(pub.code, 0);
    assert.doesNotMatch(pub.ghLog, /pr create/);
    assert.match(pub.out, /No validated commit was recorded/);
  });

  it("[#20 RD-01] on the passing path the PR is opened and names the validated commit", () => {
    const pub = runPublish("passed", goodCases(["RD-01", "RD-02"]));
    assert.equal(pub.code, 0, pub.out);
    assert.match(pub.ghLog, /pr create/);
    const body = readFileSync(join(pub.dir, "created-body.md"), "utf8");
    assert.match(body, new RegExp(`on commit \`${VALIDATED}\``));
    assert.match(body, /head is that same commit/);
  });

  it("[#20 RD-01] the branch is read by the validated SHA, and finalize pins the PR head", () => {
    // The publish job reads the branch as data at the validated commit...
    assert.match(text, /ref: \$\{\{ needs\.claude-task\.outputs\.validated_sha \}\}/);
    // ...and finalize requires the pull request's head to be that commit.
    const f = steps.get("Verify the result, then release the Issue") ?? "";
    assert.match(f, /headRefOid/);
    assert.match(f, /not the commit that passed the gate/);
    assert.match(text, /validated_sha: \$\{\{ steps\.gate\.outputs\.validated_sha \}\}/);
  });
});

describe("Issue #20: RD evidence cannot be forged through log output", () => {
  // Issue #20 review, defect 3. The evidence generator accepted any log line
  // beginning `✔` or `ok N -` that contained the tag, so branch code could
  // print one and the criterion read PASS without a test existing.
  it("[#20 RD-04] a forged log line with no such test is rejected", () => {
    const forged = ["✔ [#20 RD-01] claimed test", "ok 1 - [#20 RD-02] claimed test", ""].join("\n");
    const pub = runPublish("passed", [{ name: "an unrelated real test" }], {
      forgedLog: forged,
      e2e: [],
    });
    assert.notEqual(pub.code, 0, "a forged log line was accepted as evidence");
    assert.doesNotMatch(pub.ghLog, /pr create/);
    assert.match(pub.out, /Not every RD criterion has a passing test/);
  });

  it("[#20 RD-04] a skipped test does not satisfy a criterion", () => {
    const pub = runPublish(
      "passed",
      [
        { name: "[#20 RD-01] some proving test" },
        { name: "[#20 RD-02] a test that is not done", status: "skip" },
      ],
      { e2e: [] },
    );
    assert.notEqual(pub.code, 0, "a skipped test was counted as passing");
    assert.doesNotMatch(pub.ghLog, /pr create/);
  });

  it("[#20 RD-04] a failing tagged test is rejected", () => {
    const pub = runPublish(
      "passed",
      [
        { name: "[#20 RD-01] some proving test" },
        { name: "[#20 RD-02] a broken test", status: "fail" },
      ],
      { e2e: [] },
    );
    assert.notEqual(pub.code, 0);
    assert.doesNotMatch(pub.ghLog, /pr create/);
  });

  it("[#20 RD-04] evidence is read from the reports, not the log", () => {
    const pub = runPublish("passed", goodCases(["RD-01", "RD-02"]), {
      // The log says nothing at all; the reports carry the evidence.
      forgedLog: "no test output here whatsoever\n",
    });
    assert.equal(pub.code, 0, pub.out);
    const body = readFileSync(join(pub.dir, "created-body.md"), "utf8");
    assert.match(body, /\| RD-01 \|.*PASS/);
    assert.match(body, /not from log text/);
    // The publish step must not reach for the log as evidence any more.
    const pubStep = steps.get("Open the pull request") ?? "";
    assert.match(pubStep, /--junit "\$UNIT_JUNIT"/);
    assert.doesNotMatch(pubStep, /rd-evidence\.mjs[^\n]*--log/);
  });

  // Found while running validate:prepr for real: the report was first written
  // to `test-results/`, which is Playwright's own outputDir - and Playwright
  // CLEARS it on start. `validate:prepr` is unit tests THEN E2E, so the report
  // was deleted before the gate read it and the gate failed every run for
  // want of evidence it had produced itself. No pull request could ever open.
  it("[#20 RD-04] the unit report is written where Playwright will not delete it", () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
    const unit: string = pkg.scripts["test:unit"];
    const dest = /--test-reporter-destination=(\S+\.xml)/.exec(unit);
    assert.ok(dest, "test:unit does not write a JUnit report at all");
    assert.doesNotMatch(
      dest[1],
      /^test-results\//,
      `${dest[1]} is inside Playwright's outputDir, which it clears on start`,
    );
    // ...and the gate must read exactly the path the script writes.
    const gate = steps.get("Run the pre-PR gate") ?? "";
    assert.ok(gate.includes(dest[1]), `the gate does not read ${dest[1]}`);
  });

  it("[#20 RD-04] the gate refuses to pass without a unit test report", () => {
    const r = run("Run the pre-PR gate", { BRANCH_FOUND: "true" }, { noJunit: true });
    assert.equal(r.outputs.validation, "failed");
    assert.match(r.out, /unit test report was not produced/);
  });
});

describe("Issue #20: the UC-568 statement is about UC-568", () => {
  // Issue #20 review, defect 4. The publisher grepped all of tests/e2e for any
  // `test.fixme(`, so an unrelated future fixme would have made the pull
  // request state that the UC-568 budget assertion was still pending.
  it("[#20 RD-04] an unrelated fixme elsewhere in tests/e2e makes no UC-568 claim", () => {
    const pub = runPublish("passed", goodCases(["RD-01", "RD-02"]), {
      uc568Fixed: true,
      extraE2e: { "uc999-unrelated.spec.ts": 'test.fixme(true, "something else entirely");\n' },
    });
    assert.equal(pub.code, 0, pub.out);
    const body = readFileSync(join(pub.dir, "created-body.md"), "utf8");
    assert.match(body, /UC-568 `test.fixme`: no longer present/);
  });

  it("[#20 RD-04] the UC-568 fixme is still reported when it is genuinely there", () => {
    const pub = runPublish("passed", goodCases(["RD-01", "RD-02"]), {
      extraE2e: { "uc999-unrelated.spec.ts": "test('fine', () => {});\n" },
    });
    assert.equal(pub.code, 0, pub.out);
    const body = readFileSync(join(pub.dir, "created-body.md"), "utf8");
    assert.match(body, /UC-568 `test.fixme`: still present/);
  });

  it("[#20 RD-04] the publisher no longer greps the whole E2E directory", () => {
    const pubStep = steps.get("Open the pull request") ?? "";
    assert.doesNotMatch(pubStep, /grep -rqE 'test\\\.fixme\\\(' "\$\{BRANCH_DIR\}\/tests\/e2e"/);
    assert.match(pubStep, /uc568-fixme-state\.mjs/);
  });

  it("scripts/uc568-fixme-state.mjs exists", () => {
    assert.ok(existsSync(join(ROOT, "scripts/uc568-fixme-state.mjs")));
  });
});

describe("Issue #20: only the publishing job may create a pull request", () => {
  it("[#20 RD-06] the build job has no pull-requests write; only publish does", () => {
    const j = jobs();
    assert.deepEqual(Object.keys(j).sort(), ["claude-task", "finalize", "publish"]);
    assert.notEqual(j["claude-task"].perms["pull-requests"], "write");
    assert.equal(j["claude-task"].perms["pull-requests"], "read");
    assert.equal(j.publish.perms["pull-requests"], "write");
    assert.notEqual(j.finalize.perms["pull-requests"], "write");
  });

  it("[#20 RD-06] `gh pr create` appears only in the publish job, and Claude runs outside it", () => {
    const j = jobs();
    assert.match(j.publish.text, /gh pr create/);
    assert.doesNotMatch(j["claude-task"].text.replace(/#[^\n]*/g, ""), /gh pr create/);
    assert.doesNotMatch(j.finalize.text.replace(/#[^\n]*/g, ""), /gh pr create/);
    assert.match(j["claude-task"].text, /anthropics\/claude-code-action/);
    assert.doesNotMatch(j.publish.text, /anthropics\/claude-code-action/);
  });

  it("[#20 RD-06] publish runs only after a passed gate", () => {
    const j = jobs();
    assert.match(j.publish.text, /needs\.claude-task\.outputs\.validation == 'passed'/);
  });

  it("scripts/rd-evidence.mjs exists", () => {
    assert.ok(existsSync(join(ROOT, "scripts/rd-evidence.mjs")));
  });
});
