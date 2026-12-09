import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runSmoke } from "../../scripts/smoke.mjs";

const wf = (n: string) => readFileSync(`.github/workflows/${n}`, "utf8");
const SHA = "abc123";

function fakeFetch(opts: { status?: number; commit?: string; badPath?: string } = {}) {
  return async (url: string | URL | Request) => {
    const path = new URL(String(url)).pathname;
    if (path === "/api/version")
      return new Response(JSON.stringify({ commit: opts.commit ?? SHA }), { status: 200 });
    return new Response("ok", { status: path === opts.badPath ? (opts.status ?? 500) : 200 });
  };
}

test("[#135 RD-01] smoke passes when /, /discover, /drops load and commit equals main HEAD", async () => {
  const r = await runSmoke("https://s.example", SHA, fakeFetch());
  assert.equal(r.ok, true);
  const w = wf("staging-smoke.yml");
  assert.match(w, /deployment_status/);
  assert.match(w, /scripts\/smoke\.mjs/);
  assert.match(w, /commits\/main/);
});

test("[#135 RD-01] smoke fails on a broken page or a wrong commit", async () => {
  assert.equal((await runSmoke("https://s.example", SHA, fakeFetch({ badPath: "/drops" }))).ok, false);
  assert.equal((await runSmoke("https://s.example", SHA, fakeFetch({ commit: "old" }))).ok, false);
});

test("[#135 RD-02] red smoke blocks promotion: promote job needs the smoke gate, and a red smoke alerts", async () => {
  const r = await runSmoke("https://s.example", SHA, fakeFetch({ commit: "old" }));
  assert.equal(r.ok, false); // gate step exits non-zero on this
  const p = wf("promote.yml");
  assert.match(p, /gate:[\s\S]*smoke\.mjs/);
  assert.match(p, /promote:\s*\n\s+needs: gate/);
  assert.match(wf("staging-smoke.yml"), /if: failure\(\)[\s\S]*ALERT/);
});

test("[#135 RD-03] promotion is manual dispatch only; no automatic trigger anywhere", () => {
  const p = wf("promote.yml");
  const on = p.slice(p.indexOf("\non:"), p.indexOf("\npermissions:"));
  assert.match(on, /workflow_dispatch/);
  for (const t of ["push", "schedule", "workflow_run", "deployment_status", "pull_request"])
    assert.doesNotMatch(on, new RegExp(`^\\s+${t}:`, "m"));
  for (const f of ["staging-smoke.yml", "daily-drift.yml", "ci.yml"])
    assert.doesNotMatch(wf(f), /vercel promote/);
});

test("[#135 RD-05] daily run checks staging serves main HEAD", () => {
  const d = wf("daily-drift.yml");
  assert.match(d, /schedule:\s*\n\s+- cron:/);
  assert.match(d, /staging\.hellodrop\.ai/);
  assert.match(d, /commits\/main/);
  assert.match(d, /smoke\.mjs/);
});
