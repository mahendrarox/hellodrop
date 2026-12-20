import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { advance, initialize, type Action } from "../../lib/rehearsal/engine";
import { offerFor } from "../../lib/rehearsal/offers";
import { rehearsalSchema } from "../../lib/rehearsal/schema";
import { cardFacts } from "../../lib/demand/report";

async function scenario(
  check: (go: (action: Action) => ReturnType<typeof advance>, db: PGlite) => Promise<void>,
) {
  const db = new PGlite();
  try {
    const offer = { ...offerFor("biryani")!, deadline: Date.now() + 3600000 };
    await initialize(db, rehearsalSchema(), offer);
    const first = await advance(db, { type: "load" }, undefined, offer);
    const go = (a: Action) => advance(db, a, first.snapshot.run, offer);
    await assert.rejects(
      advance(db, { type: "prime" }, first.snapshot.run, { ...offer, deadline: 0 }),
      /Drop closed/,
    );
    const partial = await go({ type: "prime" });
    assert.deepEqual(
      [partial.snapshot.available, partial.demand?.report.units, partial.demand?.report.orders],
      [1, 8, 2],
    );
    await assert.rejects(go({ type: "prime" }), /Unavailable batch/);
    const hold = await go({ type: "reserve", units: 1, consent: true });
    assert.equal(hold.snapshot.available, 0);
    assert.equal(cardFacts(hold.demand!.report), null);
    await assert.rejects(go({ type: "interest" }));
    const paid = await go({ type: "pay" });
    assert.equal(paid.snapshot.claim, hold.snapshot.claim);
    assert.equal(paid.snapshot.gross, 3200);
    assert.equal(paid.snapshot.handle, "marco");
    assert.equal(paid.demand?.report.orders, 3);
    assert.equal(paid.demand?.report.buyers, 3);
    assert.equal(cardFacts(paid.demand!.report)?.units, "9 of 9 sold");
    await check(go, db);
  } finally {
    await db.close();
  }
}
test("[#372 RD-01] [#372 RD-02] [#372 RD-03] T-113 T-115 T-116 T-33 T-63 one batch, two independent consents and one payable pickup", () =>
  scenario(async (go, db) => {
    const pending = await go({ type: "interest" });
    assert.equal(pending.demand?.pending, true);
    assert.equal(pending.demand?.report.requests, 0);
    const confirmed = await go({ type: "confirmInterest" });
    assert.equal(confirmed.snapshot.confirmed, false);
    assert.equal(confirmed.demand?.report.requests, 1);
    assert.equal((await go({ type: "yes" })).snapshot.confirmed, true);
    assert.equal((await go({ type: "load" })).demand?.report.requests, 1);
    const scan = { type: "redeem", code: confirmed.snapshot.token! } as const;
    assert.equal((await go(scan)).status, "used");
    assert.equal((await go(scan)).status, "already_used");
    const result = await go({ type: "reconcile" });
    assert.equal(result.snapshot.earning, "payable");
    assert.equal(result.snapshot.fee, 150);
    assert.deepEqual(result.demand, confirmed.demand);
    assert.deepEqual(
      (await db.query("select jsonb_array_length(rows_json) n from hd_inventory.test_exports")).rows,
      [{ n: 3 }],
    );
    assert.deepEqual((await db.query("select count(*)::int n from hd_creator.earnings")).rows, [{ n: 1 }]);
  }));
test("[#372 RD-03] T-114 T-117 refund pauses the export, then a different buyer takes the last unit", () =>
  scenario(async (go) => {
    const paid = await go({ type: "load" });
    const reopened = await go({ type: "refund" });
    assert.equal(reopened.snapshot.available, 1);
    assert.equal(reopened.snapshot.earning, "void");
    assert.equal(cardFacts(reopened.demand!.report), null);
    const resold = await go({ type: "resell" });
    assert.equal(resold.snapshot.run, paid.snapshot.run);
    assert.equal(resold.snapshot.state, "refunded");
    assert.equal(resold.snapshot.earning, "void");
    assert.ok(resold.demand?.report.shareable);
    assert.equal(resold.demand?.report.seconds, paid.demand?.report.seconds);
    await assert.rejects(go({ type: "resell" }));
    const next = await go({ type: "restart" });
    assert.equal(next.demand?.report.units, 0);
  }));

test("[#372 RD-02] [#372 RD-03] O-19 T-117 incomplete batch evidence keeps earnings pending and the export hidden after reload", () =>
  scenario(async (go, db) => {
    const paid = await go({ type: "load" });
    await go({ type: "redeem", code: paid.snapshot.token! });
    // Drop a prior buyer's notice from the disposable provider export.
    await db.query("delete from hd_inventory.payment_inbox where (evidence->>'amountCents')::int=12800");
    const result = await go({ type: "reconcile" });
    assert.equal(result.status, "mismatch");
    assert.equal(result.snapshot.earning, "pending");
    assert.equal(cardFacts((await go({ type: "load" })).demand!.report), null);
  }));
