import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { rehearsalAllowed, rehearsalSchema } from "../../lib/rehearsal/schema";
import { initialize, advance, type Action } from "../../lib/rehearsal/engine";

test("[#364 RD-01] O-13 T-70 rehearsal only on staging with payments off or absent", () => {
  for (const [env, pay, expected] of [
    ["staging", "off", true],
    ["staging", undefined, true],
    ["staging", "on", false],
    ["staging", "owner_only", false],
    ["production", "off", false],
    ["staging", "OFF", false],
    [undefined, "off", false],
  ] as const)
    assert.equal(rehearsalAllowed({ HELLODROP_ENV: env, LIVE_PAYMENTS: pay }), expected);
});

test("[#364 RD-01] [#364 RD-02] [#364 RD-03] T-43 T-44 T-52 T-59 T-63 T-107 T-108 one local order, scoped code, cancel, verified consent, refund and repeat", async () => {
  const db = new PGlite();
  try {
    await initialize(db, rehearsalSchema());
    const go = async (a: Action) => (await advance(db, a)).snapshot;
    const hold = await go({ type: "reserve", units: 2, consent: true });
    assert.equal(hold.available, 23);
    assert.equal(hold.handle, "marco");
    await assert.rejects(go({ type: "reconcile" }));
    assert.equal((await go({ type: "cancel" })).available, 25);
    const h = await go({ type: "reserve", units: 2, consent: true });
    const p = await go({ type: "pay" });
    assert.equal(p.claim, h.claim);
    assert.equal(p.earning, "pending");
    assert.equal(p.confirmed, false);
    assert.equal((await go({ type: "yes" })).confirmed, true);
    assert.equal((await advance(db, { type: "redeem", code: "0000" })).status, "not_found");
    assert.equal((await advance(db, { type: "redeem", code: p.token! })).status, "used");
    assert.equal((await advance(db, { type: "redeem", code: p.code! })).status, "already_used");
    const e = await go({ type: "reconcile" });
    assert.equal(e.earning, "payable");
    assert.equal(e.fee, 150);
    assert.equal(e.restaurant, 4250);
    assert.equal(e.redeemed, 1);
    await go({ type: "repeat" });
    await go({ type: "reserve", units: 1, consent: false });
    assert.equal((await go({ type: "pay" })).fee, 75);
    assert.equal((await go({ type: "refund" })).earning, "void");
    await go({ type: "restart" });
    await assert.rejects(advance(db, { type: "pay" }, p.run));
    await go({ type: "reserve", units: 1, consent: false });
    assert.equal((await go({ type: "pay" })).confirmed, false);
  } finally {
    await db.close();
  }
});
