import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runSmoke } from "../../lib/release/smoke.ts";
import { GET } from "../../app/api/version/route.ts";

const SHA = "a".repeat(40);
const site = (over: Record<string, { status: number; body?: unknown }> = {}) => async (url: string) => {
  const path = new URL(url).pathname;
  const r = over[path] ?? (path === "/api/version" ? { status: 200, body: { commit: SHA } } : { status: 200 });
  return { status: r.status, ok: r.status < 400, json: async () => r.body ?? {} };
};
const wf = (n: string) => readFileSync(`.github/workflows/${n}`, "utf8");

test("[#137 RD-01] smoke passes when pages load and commit equals main HEAD; runs after staging deploy", async () => {
  const seen: string[] = [];
  const f = site();
  const res = await runSmoke({ baseUrl: "https://s.example/", expectedCommit: SHA, fetch: (u) => (seen.push(u), f(u)) });
  assert.equal(res.ok, true);
  for (const p of ["/", "/discover", "/drops", "/api/version"]) assert.ok(seen.includes("https://s.example" + p));
  const y = wf("staging-smoke.yml");
  assert.match(y, /deployment_status/);
  assert.match(y, /scripts\/smoke\.ts/);
});

test("[#137 RD-01] /api/version returns the deployed commit", async () => {
  process.env.VERCEL_GIT_COMMIT_SHA = SHA;
  assert.deepEqual(await GET().json(), { commit: SHA });
});

test("[#137 RD-02] a failing smoke (page down or wrong commit) is red, and the workflows alert and gate on it", async () => {
  const down = await runSmoke({ baseUrl: "https://s.example", expectedCommit: SHA, fetch: site({ "/drops": { status: 500 } }) });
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
  const p = wf("promote-production.yml");
  assert.ok(p.indexOf("scripts/smoke.ts") < p.indexOf("vercel promote"), "smoke gate must precede promote");
  assert.doesNotMatch(p, /continue-on-error/);
});

test("[#137 RD-03] production promotion is founder-tap only: no automatic trigger anywhere", () => {
  const p = wf("promote-production.yml");
  const on = p.split(/^jobs:/m)[0];
  assert.match(on, /workflow_dispatch:/);
  for (const t of ["push:", "schedule:", "deployment_status:", "pull_request", "workflow_run:"]) assert.ok(!on.includes(t), t);
  for (const n of ["staging-smoke.yml", "daily-drift.yml", "ci.yml", "claude-task.yml"]) {
    assert.doesNotMatch(wf(n), /vercel promote/, n);
  }
});

test("[#137 RD-04] daily run checks staging serves main HEAD", () => {
  const y = wf("daily-drift.yml");
  assert.match(y, /schedule:\s*\n\s*- cron:/);
  assert.match(y, /staging\.hellodrop\.ai/);
  assert.match(y, /refs\/heads\/main/);
  assert.match(y, /scripts\/smoke\.ts/);
});

test("[#137 RD-02] promotion verifies production serves main HEAD afterwards and alerts if not", () => {
  const p = wf("promote-production.yml");
  const promote = p.indexOf("vercel promote");
  const verify = p.indexOf("studio.hellodrop.ai");
  assert.ok(promote > 0 && verify > promote, "production verification must follow the promote");
  assert.ok(p.indexOf("scripts/smoke.ts", promote) > promote, "smoke must run again after promote");
  assert.match(p, /ALERT: production promotion not verified/);
  assert.doesNotMatch(p, /Promote the verified staging deployment/);
});

test("[#137 RD-02] promote argument is a deployment id resolved from Vercel, not the staging alias", () => {
  const p = wf("promote-production.yml");
  assert.match(p, /vercel promote "\$DEPLOYMENT_ID"/);
  assert.doesNotMatch(p, /vercel promote "?\$\{?STAGING_URL/);
  assert.match(p, /api\.vercel\.com\/v13\/deployments/);
  assert.match(p, /dpl_\*/);
});
