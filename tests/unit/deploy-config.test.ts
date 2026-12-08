import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const deploy = readFileSync(resolve(root, "docs/DEPLOY.md"), "utf8");
const vercel = JSON.parse(readFileSync(resolve(root, "vercel.json"), "utf8"));

describe("D1 deploy config", () => {
  it("[#129 RD-D1-01] vercel.json is valid and enables main deploys", () => {
    assert.equal(vercel.git.deploymentEnabled.main, true);
  });
  it("[#129 RD-D1-01] DEPLOY.md states the mapping for both projects", () => {
    assert.match(deploy, /hellodrop-studio/);
    assert.match(deploy, /`hellodrop\.ai` \(marketing site\)/);
    assert.match(deploy, /staging\.hellodrop\.ai/);
    assert.match(deploy, /studio\.hellodrop\.ai/);
  });
  it("[#129 RD-D1-01] DEPLOY.md carries the temporary-rewrite note", () => {
    assert.match(deploy, /TEMPORARY/);
    assert.match(deploy, /\/d\/:id/);
  });
  it("[#129 RD-D1-01] DEPLOY.md carries the no-promotion-during-live-Drop rule", () => {
    assert.match(deploy, /Never promote to production while a Drop is live/);
  });
});
