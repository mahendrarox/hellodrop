import { test } from "node:test";
import assert from "node:assert/strict";
import { samplePassOrigin } from "../../lib/commerce/sample-pass";

test("[#361 RD-03] T-34 QR uses the configured preview origin without reflecting arbitrary hosts", () => {
  const local = { PORT: "3010" };
  assert.equal(samplePassOrigin("127.0.0.1:3010", local), "http://127.0.0.1:3010");
  assert.equal(samplePassOrigin("localhost:3010", local), "http://localhost:3010");
  for (const host of ["localhost:3000", "127.0.0.1:3010.evil.invalid", null])
    assert.equal(samplePassOrigin(host, local), null);
  const preview = {
    VERCEL: "1",
    VERCEL_URL: "hd-test.vercel.app",
    VERCEL_BRANCH_URL: "hd-branch.vercel.app",
  };
  assert.equal(samplePassOrigin("staging.hellodrop.ai", preview), "https://staging-site.hellodrop.ai");
  assert.equal(samplePassOrigin("hd-branch.vercel.app", preview), "https://hd-branch.vercel.app");
  for (const host of ["untrusted.vercel.app", "staging.hellodrop.ai.invalid", "localhost:3000", null])
    assert.equal(samplePassOrigin(host, preview), "https://hd-test.vercel.app");
  assert.equal(samplePassOrigin("localhost:3000", { VERCEL: "1" }), null);
});
