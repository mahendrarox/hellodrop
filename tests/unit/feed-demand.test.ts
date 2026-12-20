import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { advance, initialize, type Action } from "../../lib/rehearsal/engine";
import { offerFor } from "../../lib/rehearsal/offers";
import { rehearsalSchema } from "../../lib/rehearsal/schema";
import { cashierCandidate } from "../../lib/commerce/redemption-refund-candidate";
import { sqlCheckoutCandidate } from "../../lib/commerce/sql-checkout-store-candidate";
import { hashBrowser } from "../../lib/creators/candidate";
import { firstSellout } from "./demand-stamp";
import { stockFact, stockReceipt } from "../../lib/rehearsal/stock";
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
    const referral = async () => (await db.query<{ attributed_creator_id: string; visit_id: string; attribution_source: string }>(
      "select attributed_creator_id,visit_id,attribution_source from hd_inventory.claims where id=$1",
      [hold.snapshot.claim],
    )).rows[0];
    const locked = await referral();
    assert.ok(locked.attributed_creator_id && locked.visit_id);
    assert.equal(locked.attribution_source, "browser");
    for (const field of ["attributed_creator_id", "visit_id", "attribution_source"]) {
      await assert.rejects(db.query(`update hd_inventory.claims set ${field}=null where id=$1`, [hold.snapshot.claim]), /Immutable referral/);
    }
    const paid = await go({ type: "pay" });
    assert.deepEqual(await referral(), locked);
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
    // T-33: exercise the real cashier guard before the demo compresses the pickup window.
    const cashier = cashierCandidate(db);
    assert.equal((await cashier.redeem(confirmed.snapshot.token!)).status, "outside_window");
    await db.exec(`insert into hd_inventory.cuisines(slug,label) values('other-food','Other food');
      insert into hd_inventory.restaurants(area_id,cuisine_id,slug,name,address,status,terms_accepted_at)
      select area_id,(select id from hd_inventory.cuisines where slug='other-food'),'other-seller','Other','Second counter','active',now() from hd_inventory.restaurants;
      update hd_inventory.cashier_principals set restaurant_id=(select id from hd_inventory.restaurants where slug='other-seller')`);
    assert.equal((await cashier.redeem(confirmed.snapshot.token!)).status, "not_found");
    await db.exec("update hd_inventory.cashier_principals set restaurant_id=(select restaurant_id from hd_inventory.drops)");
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
test("[#372 RD-01] [#372 RD-03] T-114 T-117 refund pauses the export, then a different buyer takes the last unit", () =>
  scenario(async (go, db) => {
    const paid = await go({ type: "load" });
    // PostgreSQL fires triggers of the same kind in alphabetical order.
    const triggers = await db.query<{ tgname: string }>(
      "select tgname from pg_trigger where tgrelid='hd_inventory.drop_runs'::regclass and not tgisinternal and (tgtype & 2)=2 and (tgtype & 16)=16 order by tgname",
    );
    const names = triggers.rows.map((row) => row.tgname);
    assert.ok(names.includes("guard_ledger_counts"));
    assert.ok(names.includes("stamp_full_batch"));
    assert.ok(names.indexOf("guard_ledger_counts") < names.indexOf("stamp_full_batch"));
    const stamp = await firstSellout(db);
    const reopened = await go({ type: "refund" });
    assert.equal(reopened.snapshot.available, 1);
    assert.equal(reopened.snapshot.earning, "void");
    assert.equal(cardFacts(reopened.demand!.report), null);
    const resold = await go({ type: "resell" });
    assert.equal(await firstSellout(db), stamp);
    assert.equal(resold.snapshot.run, paid.snapshot.run);
    assert.equal(resold.snapshot.state, "refunded");
    assert.equal(resold.snapshot.earning, "void");
    assert.ok(resold.demand?.report.shareable);
    assert.equal(resold.demand?.report.seconds, paid.demand?.report.seconds);
    await assert.rejects(go({ type: "resell" }));
    const next = await go({ type: "restart" });
    assert.equal(next.demand?.report.units, 0);
  }));

test("[#372 RD-01] [#372 RD-02] [#372 RD-03] D-17 D-18 T-6 T-114 O-19 T-117 incomplete batch evidence keeps earnings pending and the export hidden after reload", () =>
  scenario(async (go, db) => {
    const paid = await go({ type: "load" });
    await go({ type: "redeem", code: paid.snapshot.token! });
    // Drop a prior buyer's notice from the disposable provider export.
    await db.query("delete from hd_inventory.payment_inbox where (evidence->>'amountCents')::int=12800");
    const result = await go({ type: "reconcile" });
    assert.equal(result.status, "mismatch");
    assert.equal(result.snapshot.earning, "pending");
    const { snapshot, demand } = await go({ type: "load" });
    const report = demand!.report;
    assert.equal(cardFacts(report), null);
    assert.equal(snapshot.available, 0);
    assert.equal(report.units, report.quantity);
    const face = (d: typeof report) =>
      stockFact(stockReceipt(snapshot.state, snapshot.available, d), d.quantity, "9 left");
    assert.match(face(report), /^Sold out in /);
    assert.equal(face({ ...report, face_seconds: 11100 }), "Sold out in 3 hours");
    assert.equal(face({ ...report, face_seconds: 0 }), "Sold out in under 1 minute");
    assert.equal(face({ ...report, face_seconds: null }), "Sold out");
    assert.equal(face({ ...report, units: 8, held: 1 }), "All being claimed");
    assert.equal(face({ ...report, units: 8 }), "Back soon");
    assert.equal(stockFact("used|10|full|0", 9, "9 left"), "9 left");
    // Vary only the disposable opening clock relative to the first paid sell-out.
    for (const [ms, expected] of [
      [59400, "under 1 minute"], [60000, "1 minute"],
      [10799400, "2 hours"], [10800000, "3 hours"],
    ] as const) {
      await db.exec(`alter table hd_inventory.drop_runs disable trigger user;
        update hd_inventory.drop_runs set opens_at=first_sold_out_at-interval '${ms} milliseconds';
        alter table hd_inventory.drop_runs enable trigger user`);
      const timed = (await go({ type: "load" })).demand!.report;
      assert.equal(timed.seconds, Math.ceil(ms / 1000));
      assert.equal(timed.face_seconds, Math.floor(ms / 1000));
      assert.equal(face(timed), "Sold out in " + expected);
    }
  }));

test("[#372 RD-01] T-113 O-17 repeated buyer, inclusive ten-minute cut and reversed provider notices", async () => {
  const db = new PGlite();
  try {
    const offer = { ...offerFor("biryani")!, stock: 6, deadline: Date.now() + 3600000 };
    await initialize(db, rehearsalSchema(), offer);
    const load = () => advance(db, { type: "load" }, undefined, offer);
    const runId = (await load()).snapshot.run;
    const store = sqlCheckoutCandidate(db, db);
    async function hold(phone: string) {
      const h = await store.reserve({
        runId, phone, units: 2, browserHash: await hashBrowser(crypto.randomUUID()), requestId: crypto.randomUUID(),
      });
      const key = h.id.replaceAll("-", "");
      const sessionId = "cs_test_" + key;
      await store.attach(h.id, sessionId, null);
      return async (completedAt: string) => {
        const event = { id: "evt_" + key, kind: "paid", livemode: false, claimId: h.id,
          sessionId, intentId: "pi_" + key, amountCents: h.unitCents * 2, currency: "usd", completedAt };
        const result = await db.query("select hd_inventory.process_test_payment(hd_inventory.enqueue_test_payment($1::jsonb)) result", [JSON.stringify(event)]);
        assert.deepEqual(result.rows, [{ result: "fulfilled" }]);
      };
    }
    const clock = async () => (await db.query<{ t: string }>("select clock_timestamp()::text t")).rows[0].t;
    const buyer = "+14695550141";
    const first = await hold(buyer);
    await first(await clock());
    const earlier = await hold(buyer);
    const later = await hold("+14695550142");
    // Align only the disposable run clock. No edits to sales, payments or ledger totals.
    await db.exec(`alter table hd_inventory.drop_runs disable trigger user;
      update hd_inventory.drop_runs set opens_at=clock_timestamp()-interval '10 minutes';
      alter table hd_inventory.drop_runs enable trigger user`);
    const cut = (await db.query<{ t: string }>("select (opens_at+interval '10 minutes')::text t from hd_inventory.drop_runs")).rows[0].t;
    const last = await clock();
    assert.notEqual(last, cut);
    await later(last);
    assert.equal((await load()).demand!.report.seconds, null);
    await earlier(cut);
    const d = (await load()).demand!.report;
    assert.deepEqual([d.units, d.orders, d.buyers, d.first_ten], [6, 3, 2, 4]);
    assert.equal(d.timeline[1][0], 600);
    assert.ok(d.timeline[2][0] > 600);
    assert.equal(await firstSellout(db), last);
    assert.equal(d.shareable, true);
  } finally { await db.close(); }
});

test("[#372 RD-01] T-113 prime honors the selected offer's one-unit phone limit", async () => {
  const db = new PGlite();
  try {
    const base = offerFor("biryani")!;
    const offer = { ...base, run: { ...base.run, max_units_per_phone: 1 as const }, deadline: Date.now() + 3600000 };
    await initialize(db, rehearsalSchema(), offer);
    const { snapshot } = await advance(db, { type: "load" }, undefined, offer);
    const prime = await advance(db, { type: "prime" }, snapshot.run, offer);
    const d = prime.demand!.report;
    assert.deepEqual([d.units, d.orders, d.buyers, prime.snapshot.available], [8, 8, 8, 1]);
    await assert.rejects(advance(db, { type: "reserve", units: 2, consent: false }, snapshot.run, offer), /Phone limit exceeded/);
  } finally { await db.close(); }
});
