import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
const ci = readFileSync(".github/workflows/ci.yml", "utf8");
const config = readFileSync("tests/e2e/playwright.config.ts", "utf8");
const section = (name: string, next: string) => ci.split("  " + name + ":\n")[1].split("  " + next + ":\n")[0];

test("[#544 RD-01] S-3 S-4 T-34 complete isolated four-shard suite preserves both projects and public checks", () => {
  const shards = section("e2e-shard", "e2e");
  assert.match(shards, /fail-fast: false/);
  assert.match(shards, /shard: \[1, 2, 3, 4\]/);
  assert.match(shards, /npm run test:e2e -- --shard=\$\{\{ matrix\.shard \}\}\/4 --reporter=blob\s*\n/);
  assert.doesNotMatch(shards, /--project|--grep|continue-on-error/);
  assert.match(config, /fullyParallel: false/);
  assert.match(config, /workers: 1/);
  assert.match(config, /retries: process\.env\.CI \? 1 : 0/);
  assert.match(config, /mobile-chromium/);
  assert.match(config, /desktop-chromium/);
  const pub = section("public-release", "e2e-shard");
  for (const check of ["verify-startup-refusal.mjs", "public-content.test.mjs", "verify-public-release.mjs", "public-release-screenshots"]) assert.ok(pub.includes(check));
});

test("[#544 RD-02] S-3 S-4 T-34 reject missing, duplicate, empty and unexpected shards before report merge", () => {
  const root = mkdtempSync(join(tmpdir(), "hd-shards-"));
  try {
    const input = join(root, "in"), output = join(root, "out");
    mkdirSync(input);
    const add = (n: number, bytes = "fixture") => {
      const dir = join(input, "playwright-blob-" + n);
      mkdirSync(dir);
      writeFileSync(join(dir, "report.zip"), bytes);
      return dir;
    };
    const run = () => spawnSync(process.execPath, ["scripts/collect-playwright-shards.mjs", input, output], { encoding: "utf8" });
    for (const n of [1, 2, 3]) add(n);
    assert.notEqual(run().status, 0);
    const fourth = add(4, "");
    assert.notEqual(run().status, 0);
    writeFileSync(join(fourth, "report.zip"), "fixture");
    writeFileSync(join(fourth, "second.zip"), "fixture");
    assert.notEqual(run().status, 0);
    rmSync(join(fourth, "second.zip"));
    const extra = add(5);
    assert.notEqual(run().status, 0);
    rmSync(extra, { recursive: true });
    assert.equal(run().status, 0);
    assert.deepEqual(readdirSync(output).sort(), ["shard-1.zip", "shard-2.zip", "shard-3.zip", "shard-4.zip"]);
    assert.notEqual(run().status, 0); // no stale output reuse
  } finally { rmSync(root, { recursive: true, force: true }); }
  const aggregate = section("e2e", "delivery-trace");
  for (const required of ["needs: [public-release, e2e-shard]", 'test "$SHARDS" = success', 'test "$PUBLIC" = success', "collect-playwright-shards.mjs", "merge-reports --reporter=html,json,github", "playwright-results/results.json", "npm run rtm", "name: playwright-report", "if-no-files-found: error"]) assert.ok(aggregate.includes(required), required);
  assert.ok(aggregate.indexOf("collect-playwright-shards.mjs") < aggregate.indexOf("merge-reports"));
  assert.ok(aggregate.indexOf("merge-reports") < aggregate.indexOf("npm run rtm"));
});

test("[#544 RD-03] S-3 S-4 T-34 preserve read-only CI, existing required gate and delivery report path", () => {
  assert.match(ci, /^permissions:\n  contents: read$/m);
  assert.doesNotMatch(ci, /contents: write|id-token: write|continue-on-error/);
  assert.match(ci, /name: Playwright E2E \(mobile-first\)/);
  assert.match(ci, /needs: \[gate, e2e\]/);
  assert.match(ci, /E2E_RESULT: \$\{\{ needs\.e2e\.result \}\}/);
  assert.match(ci, /name: playwright-report\n          path: delivery-evidence\/e2e/);
  assert.match(ci, /npm run test:unit/);
  assert.match(ci, /npm run rtm:check/);
  assert.match(ci, /node scripts\/fast-e2e\.mjs/);
  assert.match(ci, /Secret scan \(gitleaks\)/);
});
