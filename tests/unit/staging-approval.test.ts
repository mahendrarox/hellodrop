import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";

test("[#501 RD-01] S-3 R-1 Staging merge rules agree and preserve the publication gates", () => {
  const sections = ["WORKING-RULES.md", "HANDOFF.md"].map(path => {
    const doc = readFileSync(path, "utf8");
    assert.doesNotMatch(doc, /never merge to .?main.? without|no merge without owner approval/i);
    const rule = doc.split("## Standing approval for staging\n")[1]?.split("\n## ")[0].trim();
    assert.ok(rule, path);
    return rule;
  });
  assert.ok(readFileSync("WORKING-RULES.md", "utf8").includes("A fourth attempt is a decision for Mahendra, not the agent."));
  assert.equal(sections[0], sections[1]);
  const rule = sections[0];
  assert.match(rule, /Claude.*PASS.*exact current PR commit.*every required check is green/);
  assert.match(rule, /changed head needs a fresh Claude PASS/);
  assert.match(rule, /Delivery builder: codex\nDelivery claim: delivery\/issue-N/);
  for (const scope of ["production", "www", "real money", "real texts", "keys", "database installs", "change to the plan"]) {
    assert.ok(rule.includes(scope), scope);
  }
  assert.match(rule, /Restaurant confirmation and founder authorization/);
});
