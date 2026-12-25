import assert from "node:assert/strict";
import test from "node:test";
import { checkPublicContent } from "./public-content.mjs";

test("a private server map still rejects key-shaped values", () => {
  const path = ".next/server/chunks/sample.js.map";
  checkPublicContent("STRIPE_SECRET_KEY", path, []);
  const sample = "sk_" + "live_" + "a".repeat(16);
  assert.throws(() => checkPublicContent(sample, path, []), { message: "Key-shaped value in " + path });
});
test("runtime JavaScript rejects a provider address", () => {
  assert.throws(() => checkPublicContent("api.stripe.com", ".next/server/runtime.js", []),
    { message: "Unexpected word api.stripe.com in .next/server/runtime.js" });
});
