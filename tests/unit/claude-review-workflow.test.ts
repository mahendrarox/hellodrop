/** Acceptance tests for .github/workflows/claude-review.yml (Issue #52). */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const text = readFileSync(resolve(import.meta.dirname, "../../.github/workflows/claude-review.yml"), "utf8");
const code = text.split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");

describe("claude-review workflow", () => {
  it("[#52 RD-01] triggers on pull_request opened+synchronize and reviews the head SHA with claude-code-action", () => {
    assert.match(code, /on:\n  pull_request:\n    types: \[opened, synchronize\]/);
    assert.match(code, /ref: \$\{\{ github\.event\.pull_request\.head\.sha \}\}/);
    assert.match(code, /uses: anthropics\/claude-code-action@[0-9a-f]{40}/);
    assert.doesNotMatch(code, /pull_request_target/);
  });

  it("[#52 RD-02] job permissions are read-only except pull-requests: write", () => {
    const block = code.match(/    permissions:\n((?:      .*\n)+)/)?.[1] ?? "";
    const perms = Object.fromEntries(
      block.split("\n").filter(Boolean).map((l) => l.trim().split(/\s+#.*$/)[0].split(": ")),
    );
    assert.deepEqual(perms, { contents: "read", issues: "read", "pull-requests": "write" });
    assert.equal(code.match(/^permissions: \{\}$/m)?.[0], "permissions: {}");
    assert.doesNotMatch(code, /contents: write|actions: write|workflows: write|id-token/);
    assert.doesNotMatch(code, /git push|gh pr merge|gh pr review|--approve|Bash\(git (push|commit)/);
    assert.match(code, /persist-credentials: false/);
  });

  it("[#52 RD-03] uses its own concurrency group, not claude-task", () => {
    const group = code.match(/concurrency:\n  group: (.+)/)?.[1] ?? "";
    assert.match(group, /^claude-review/);
    assert.doesNotMatch(group, /claude-task/);
  });

  it("[#52 RD-04] prompt checks RD criteria and Section 4 checklist and posts P0/P1/P2 findings", () => {
    for (const s of [
      "RD acceptance criteria",
      "full-value assertions",
      "both branches exercised",
      "async guards",
      "selection reset",
      "tagged-test sufficiency",
      "gh pr comment",
      "P0",
      "P1",
      "P2",
    ]) {
      assert.ok(code.includes(s), `prompt must mention: ${s}`);
    }
  });

  it("[#52 RD-05] labels results a Tier-1 pre-check, never independent review", () => {
    assert.match(code, /Tier-1 pre-check \(automated\)/);
    assert.match(code, /NOT independent review/);
    assert.match(code, /never call it\s+independent review/);
  });
});
