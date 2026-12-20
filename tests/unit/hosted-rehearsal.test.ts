import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { origin, matches, permitted } from "../hosted/rehearsal.mjs";

test("[#364 RD-01] T-52 preview identity is limited to the rehearsal and its assets", () => {
  assert.equal(
    new URL(origin).hostname,
    "hellodrop-staging-git-delivery-issue-364-dealspros-projects.vercel.app",
  );
  const path = "/rehearsal/@marco";
  for (const p of [
    path,
    "/_next/static/test.js",
    "/rehearsal-runtime/pglite.data.gzip.bin",
    "/p1a-fixtures/biryani.webp",
  ])
    assert.equal(permitted(origin + p, "GET"), true);
  for (const url of [
    origin + "/api/checkout",
    origin + "/rehearsal/other",
    origin + "/_next/static/../../api/test",
    "https://hellodrop.ai" + path,
    origin + ".example.invalid" + path,
    "http://127.0.0.1" + path,
  ])
    assert.equal(permitted(url, "GET"), false);
  assert.equal(permitted(origin + path, "POST"), false);
});

test("[#364 RD-02] T-107 reject a stale deployment, redirect or absent credential", async () => {
  const sha = "d".repeat(40);
  await assert.rejects(matches(sha, ""));
  await assert.rejects(matches("short", "fixture"));
  for (const status of [302, 401, 403])
    await assert.rejects(
      matches(sha, "fixture", async () => new Response(null, { status })),
      /access refused/,
    );
  assert.equal(await matches(sha, "fixture", async () => Response.json({ commit: "e".repeat(40) })), false);
  assert.equal(
    await matches(sha, "fixture", async (url, init) => {
      assert.equal(url, origin + "/api/version");
      assert.equal(init?.redirect, "manual");
      assert.equal(new Headers(init?.headers).get("x-vercel-trusted-oidc-idp-token"), "fixture");
      return Response.json({ commit: sha });
    }),
    true,
  );
});

test("[#364 RD-03] T-70 hosted workflow is restricted to the staging branch", () => {
  const doc = parse(readFileSync(".github/workflows/hosted-rehearsal.yml", "utf8"));
  assert.deepEqual(doc.on.push.branches, ["delivery/issue-364"]);
  assert.deepEqual(Object.keys(doc.on).sort(), ["deployment_status", "push"]);
  assert.deepEqual(doc.permissions, {});
  const job = doc.jobs.rehearsal;
  assert.deepEqual(job.permissions, { contents: "read", "id-token": "write" });
  assert.match(job.if, /github.ref == 'refs\/heads\/delivery\/issue-364'/);
  assert.match(job.if, /deployment_status.state == 'success'/);
});
