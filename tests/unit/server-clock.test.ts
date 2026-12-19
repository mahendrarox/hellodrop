import test from "node:test";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serverNow } from "../../lib/time/server-clock";
import { UPCOMING, END } from "../e2e/fixtures/instants";

const dir = join(tmpdir(), "hellodrop-e2e-abcABC");
const env = {
  HELLODROP_E2E_CLOCK: "managed-loopback", HELLODROP_E2E_NOW: UPCOMING,
  DEALSPRO_ENV: "staging", LIVE_PAYMENTS: "off",
  ALERTS_FILE: join(dir,"alerts.jsonl"), DROPLIST_FILE: join(dir,"droplist.json"),
  REMINDERS_FILE: join(dir,"reminders.json"), STRIPE_SECRET_KEY: "sk_test_e2e_placeholder",
  NEXT_PUBLIC_SUPABASE_URL: "https://stagingprojectref.supabase.co",
  DEALSPRO_PRODUCTION_SUPABASE_REF: "productionprojref",
};

test("[#352 RD-01] real clock by default and exact isolated UTC overrides", () => {
  const start = Date.now();
  const now = serverNow({});
  assert(now >= start && now <= Date.now());
  for (const t of [Date.parse(UPCOMING), END-1, END, END+1])
    assert.equal(serverNow({...env, HELLODROP_E2E_NOW: new Date(t).toISOString()}), t);
});

test("[#352 RD-04] refuse public, hosted, production, ambiguous or unsafe clocks", () => {
  for (const overrides of [
    { HELLODROP_E2E_CLOCK: undefined }, { HELLODROP_E2E_NOW: undefined },
    { HELLODROP_E2E_NOW: "2026-02-31T00:00:00.000Z" }, { HELLODROP_E2E_NOW: "invalid" },
    { HELLODROP_E2E_NOW: "2026-12-18T02:00:00" }, { VERCEL: "1" }, { VERCEL_ENV: "preview" },
    { NEXT_PUBLIC_HELLODROP_E2E_NOW: UPCOMING }, { DEALSPRO_ENV: "production" },
    { HELLODROP_ENV: "production" }, { HELLODROP_ALLOW_SMS: "true" },
    { HELLODROP_ALLOW_TRANSACTIONAL_SMS: "true" }, { LIVE_PAYMENTS: "on" },
    { E2E_BASE_URL: "https://example.invalid" }, { STRIPE_SECRET_KEY: "wrong" },
    { ALERTS_FILE: "shared" }, { REMINDERS_FILE: "/tmp/shared" }, { DROPLIST_FILE: undefined },
  ]) assert.throws(() => serverNow({...env,...overrides}));
});
