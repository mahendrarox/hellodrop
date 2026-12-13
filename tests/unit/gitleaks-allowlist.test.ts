import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const toml = readFileSync(new URL("../../.gitleaks.toml", import.meta.url), "utf8");
const block = toml.slice(toml.indexOf("[[allowlists]]"));
const regexes = [...block.matchAll(/'''(.+?)'''/g)].map((m) => m[1]);

// Built dynamically so no new key-shaped literal is committed.
const fixture = "0011223344556677".concat("8899aabbccddeeff");
// Eighth: descriptive synthetic fixture from unmerged #225 branch (Dec 13).
const eighthFixture = ["sk", "live", "secretvalue"].join("_");

const SIX = [
  "^sk_test_abc$",
  "^sk_live_abc$",
  "^sk_test_replace_me$",
  "^sk_test_e2e_placeholder$",
  "^sk_test_ci_placeholder$",
  "^sk_live_should_be_refused$",
];

describe("gitleaks allowlist", () => {
  it("[#182 RD-01] allowlists exactly eight values under regexTarget secret, the seventh and eighth anchored regexes", () => {
    assert.match(block, /regexTarget = "secret"/);
    assert.equal(regexes.length, 8);
    const seventh = regexes[6];
    assert.ok(seventh.startsWith("^") && seventh.endsWith("$"));
    assert.equal(seventh, `^${fixture}$`);
    assert.equal(regexes[7], `^${eighthFixture}$`);
    assert.equal(toml.match(/\[\[allowlists\]\]/g)?.length, 1);
  });

  it("[#182 RD-02] seventh regex matches the fixture, rejects a mutation and a longer superstring", () => {
    const re = new RegExp(regexes[6]);
    assert.ok(re.test(fixture));
    assert.ok(!re.test(fixture.slice(0, -1) + "0"));
    assert.ok(!re.test("x" + fixture));
    assert.ok(!re.test(fixture + "00"));
  });

  it("[#182 RD-03] the six pre-existing placeholder regexes are present and unchanged", () => {
    assert.deepEqual(regexes.slice(0, 6), SIX);
  });
});
