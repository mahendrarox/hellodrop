import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { confirmLinkPath } from "../../lib/drops/gates";

test("[#172 RD-08] generated confirmation links use the canonical /confirm path", () => {
  const link = confirmLinkPath({ id: "d1", ...({} as object) } as Parameters<typeof confirmLinkPath>[0]);
  assert.match(link, /^\/confirm\?drop=d1&v=/);
  assert.ok(!link.includes("/studio"));
});

test("[#172 RD-10] studio layout states routing separation is not authentication or access control", () => {
  const src = readFileSync(new URL("../../app/studio/layout.tsx", import.meta.url), "utf8");
  assert.match(src, /routing separation is NOT authentication or access control/i);
});
