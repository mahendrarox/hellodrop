/**
 * Issue #133: the publish job posts `@codex review` once, right after it
 * creates the pull request. Static checks on the workflow files.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../..");
const wf = readFileSync(resolve(ROOT, ".github/workflows/claude-task.yml"), "utf8");
const start = wf.indexOf("\n  publish:");
const end = wf.indexOf("\n  finalize:");
const publish = wf.slice(start, end);

describe("publish job posts @codex review", () => {
  it("[#133 RD-01] comments exactly `@codex review` on the PR right after gh pr create", () => {
    assert.ok(start > 0 && end > start, "publish job located");
    const create = publish.indexOf("gh pr create");
    const comment = publish.indexOf("gh pr comment");
    assert.ok(create >= 0 && comment > create, "comment follows create");
    assert.match(publish, /pr_url="\$\(gh pr create /);
    assert.match(publish, /gh pr comment "\$pr_url" --repo "\$REPO" --body "@codex review"/);
  });

  it("[#133 RD-02] the comment command appears once, after the already-exists exits", () => {
    assert.equal((publish.match(/gh pr comment/g) ?? []).length, 1);
    assert.equal((wf.match(/gh pr comment/g) ?? []).length, 1);
    const comment = publish.indexOf("gh pr comment");
    const recoveryExit = publish.indexOf("Recovery: the pull request");
    assert.ok(recoveryExit >= 0 && recoveryExit < comment, "existing-PR exit precedes comment");
    assert.equal((publish.match(/^\s*(?:pr_url="\$\()?gh pr create /gm) ?? []).length, 1);
  });

  it("[#133 RD-03] no codex-review.yml workflow file exists", () => {
    assert.equal(existsSync(resolve(ROOT, ".github/workflows/codex-review.yml")), false);
  });
});
