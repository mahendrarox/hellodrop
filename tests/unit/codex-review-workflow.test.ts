/**
 * Tests for .github/workflows/codex-review.yml (Issue #131). They assert on
 * the workflow file itself: no YAML parser is a dependency, so the file is
 * checked structurally as text.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const text = readFileSync(
  resolve(import.meta.dirname, "../../.github/workflows/codex-review.yml"),
  "utf8",
);
const code = text.split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");

describe("codex-review workflow", () => {
  it("[#131 RD-01] posts a single @codex review comment when a PR is opened", () => {
    assert.match(code, /^on:\n {2}pull_request:\n {4}types: \[opened\]\n/m);
    assert.match(code, /createComment\(/);
    assert.equal((code.match(/createComment\(/g) ?? []).length, 1);
    assert.match(code, /body: "@codex review",/);
    assert.match(code, /issue_number: context\.payload\.pull_request\.number/);
    assert.match(code, /^permissions:\n {2}pull-requests: write\n(?! {2}\S)/m);
    assert.equal((code.match(/^jobs:/gm) ?? []).length, 1);
    assert.equal((code.match(/^ {4}steps:/gm) ?? []).length, 1);
  });

  it("[#131 RD-02] does not re-post when commits are pushed to an open PR", () => {
    assert.doesNotMatch(code, /synchronize|reopened|ready_for_review|push:|schedule:|issue_comment/);
    assert.deepEqual(code.match(/^ {2}\w+:/gm)?.filter((k) => /pull_request|push/.test(k)), ["  pull_request:"]);
    assert.match(code, /types: \[opened\]/);
    assert.doesNotMatch(code, /pull_request_target/);
  });
});
