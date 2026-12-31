import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { runSmoke } from "../../lib/release/smoke.ts";
import { GET } from "../../app/api/version/route.ts";

const SHA = "a".repeat(40);
const site = (over: Record<string, { status: number; body?: unknown }> = {}) => async (url: string) => {
  const path = new URL(url).pathname;
  const r = over[path] ?? (path === "/api/version" ? { status: 200, body: { commit: SHA } } : { status: 200 });
  return { status: r.status, ok: r.status < 400, json: async () => r.body ?? {} };
};
const wf = (n: string) => readFileSync(`.github/workflows/${n}`, "utf8");

test("[#141 RD-01] smoke passes when pages load and commit equals main HEAD; runs after staging deploy", async () => {
  const seen: string[] = [];
  const f = site();
  const res = await runSmoke({ baseUrl: "https://s.example/", expectedCommit: SHA, fetch: (u) => (seen.push(u), f(u)) });
  assert.equal(res.ok, true);
  for (const p of ["/", "/studio", "/studio/discover", "/studio/drops", "/api/version"]) assert.ok(seen.includes("https://s.example" + p));
  const y = wf("staging-smoke.yml");
  assert.match(y, /workflow_dispatch:/);
  assert.doesNotMatch(y, /deployment_status/);
  assert.match(y, /scripts\/smoke\.ts --protected/);
  assert.match(wf("publish-staging.yml"), /scripts\/smoke\.ts --protected/);
});

test("[#141 RD-01] /api/version returns the deployed commit", async () => {
  process.env.VERCEL_GIT_COMMIT_SHA = SHA;
  const identity = await GET().json();
  assert.equal(identity.commit, SHA);
  assert.deepEqual(Object.keys(identity).sort(), ["commit", "environment"]);
});

test("[#141 RD-02] a failing smoke (page down or wrong commit) is red, and staging alerts on it", async () => {
  const down = await runSmoke({ baseUrl: "https://s.example", expectedCommit: SHA, fetch: site({ "/studio/drops": { status: 500 } }) });
  assert.equal(down.ok, false);
  const stale = await runSmoke({
    baseUrl: "https://s.example",
    expectedCommit: SHA,
    fetch: site({ "/api/version": { status: 200, body: { commit: "b".repeat(40) } } }),
  });
  assert.equal(stale.ok, false);
  assert.match(stale.failures[0], /not main HEAD/);
  assert.equal((await runSmoke({ baseUrl: "https://s.example", expectedCommit: "", fetch: site() })).ok, false);
  const y = wf("staging-smoke.yml");
  assert.match(y, /state=failure -f context=staging-smoke/);
  assert.match(y, /gh issue create/);
});

test("[#141 RD-03] the disabled promotion workflow retains only the manual trigger", () => {
  const p = wf("promote-production.yml");
  const on = p.split(/^jobs:/m)[0];
  assert.match(on, /workflow_dispatch:/);
  for (const t of ["push:", "schedule:", "deployment_status:", "pull_request", "workflow_run:"]) assert.ok(!on.includes(t), t);
  for (const n of ["staging-smoke.yml", "daily-drift.yml", "ci.yml", "claude-task.yml"]) {
    assert.doesNotMatch(wf(n), /vercel promote/, n);
  }
});

test("[#141 RD-04] daily run checks staging serves main HEAD", () => {
  const y = wf("daily-drift.yml");
  assert.match(y, /schedule:\s*\n\s*- cron:/);
  assert.match(y, /STAGING_RESOLVE_ALIAS/);
  assert.doesNotMatch(y, /staging\.hellodrop\.ai/);
  assert.match(y, /refs\/heads\/main/);
  assert.match(y, /scripts\/smoke\.ts/);
});

function runCli(url: string, commit: string): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve) => {
    const c = spawn(process.execPath, ["--import", "tsx", "scripts/smoke.ts"], {
      env: { ...process.env, STAGING_URL: url, EXPECTED_COMMIT: commit },
    });
    let out = "";
    c.stdout.on("data", (d) => (out += d));
    c.stderr.on("data", (d) => (out += d));
    c.on("close", (code) => resolve({ code, out }));
  });
}
async function withStub(commit: string, fn: (url: string) => Promise<void>) {
  const srv = createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    res.end(req.url === "/api/version" ? JSON.stringify({ commit }) : "{}");
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  try {
    await fn(`http://127.0.0.1:${(srv.address() as { port: number }).port}`);
  } finally {
    srv.close();
  }
}

test("[#141 RD-05] smoke CLI executes as a subprocess exactly as the workflows invoke it (green and red)", async () => {
  await withStub(SHA, async (url) => {
    const ok = await runCli(url, SHA);
    assert.equal(ok.code, 0, ok.out);
    assert.match(ok.out, /smoke green/);
    const bad = await runCli(url, "c".repeat(40));
    assert.equal(bad.code, 1, bad.out);
    assert.match(bad.out, /SMOKE RED/);
  });
  for (const n of ["staging-smoke.yml", "daily-drift.yml"]) {
    assert.match(wf(n), /node --import tsx scripts\/smoke\.ts/, n);
  }
});

test("[#539 RD-01] S-3 S-4 T-117 no credentials, provider, checkout or conditional bypass in the disabled workflow", () => {
  const p = wf("promote-production.yml");
  assert.doesNotMatch(p, /secrets\.|github\.|uses:|if:|continue-on-error|vercel|STAGING_URL|DEPLOYMENT_ID|gh issue/i);
});
