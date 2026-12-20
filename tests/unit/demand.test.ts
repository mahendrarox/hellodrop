import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { initialize, localServices, advance } from "../../lib/rehearsal/engine";
import { simulate } from "../../lib/rehearsal/demand";
import { rehearsalSchema, rehearsalAllowed } from "../../lib/rehearsal/schema";
import { firstSellout } from "./demand-stamp";
import { cardFacts } from "../../lib/demand/report";

async function example(fn: (db: PGlite) => Promise<void>) {
  const db = new PGlite();
  try {
    await initialize(db, rehearsalSchema(), true);
    await fn(db);
  } finally {
    await db.close();
  }
}
test("[#366 RD-01] T-113 T-114 last hold, multi-unit sales, provider retries, first sell-out, resale and cancellation", () =>
  example(async (db) => {
    const first = (await simulate(db, "fill")).report;
    assert.deepEqual([first.units, first.orders, first.buyers, first.timeline.length], [24, 6, 6, 6]);
    assert.equal(cardFacts(first), null);
    await advance(db, { type: "reserve", units: 1, consent: false });
    const held = (await simulate(db, "load")).report;
    assert.equal(held.held, 1);
    assert.equal(cardFacts(held), null);
    await advance(db, { type: "cancel" });
    const paid = (await simulate(db, "fill")).report;
    assert.equal(paid.units, 25);
    assert.equal(paid.orders, 7);
    assert.equal(
      paid.first_ten,
      paid.timeline.filter(([sec]) => sec <= 600).reduce((s, [, u]) => s + u, 0),
    );
    assert.equal(paid.seconds, Math.ceil(paid.timeline.at(-1)![0]));
    assert.equal(cardFacts({ ...paid, seconds: 601 })?.duration, "11 min");
    assert.equal(cardFacts({ ...paid, seconds: 59 })?.duration, "under 1 min");
    await db.exec("select hd_inventory.process_test_payment(event_id) from hd_inventory.payment_inbox");
    assert.deepEqual((await simulate(db, "load")).report, paid);
    const stamp = await firstSellout(db);
    const reopened = (await simulate(db, "refund")).report;
    assert.equal(reopened.units, 24);
    assert.equal(cardFacts(reopened), null);
    const resold = (await simulate(db, "fill")).report;
    assert.equal(await firstSellout(db), stamp);
    assert.equal(resold.seconds, paid.seconds);
    assert.ok(cardFacts(resold));
    await db.exec("update hd_inventory.drop_runs set cancelled_at=now()");
    assert.equal(cardFacts((await simulate(db, "load")).report), null);
  }));
test("[#366 RD-01] T-114 a quantity cut cannot create a marketing claim", () =>
  example(async (db) => {
    await simulate(db, "fill");
    await db.exec("update hd_inventory.drop_runs set quantity=24");
    const report = (await simulate(db, "load")).report;
    assert.equal(report.seconds, null);
    assert.equal(cardFacts(report), null);
    assert.equal((await db.query("select quantity from hd_demand.inventory where reduced")).rows.length, 1);
  }));
test("[#366 RD-01] T-114 retained capacity after a post-close refund cannot count as a sale", () =>
  example(async (db) => {
    await simulate(db, "fill");
    await simulate(db, "fill");
    await db.exec(`alter table hd_inventory.drop_runs disable trigger user;
    update hd_inventory.drop_runs set closes_at=now()-interval '1 second';
    alter table hd_inventory.drop_runs enable trigger user`);
    const report = (await simulate(db, "refund")).report;
    assert.equal(
      (await db.query<{ paid_units: number }>("select paid_units from hd_inventory.drop_runs")).rows[0]
        .paid_units,
      25,
    );
    assert.equal(report.units, 24);
    assert.equal(cardFacts(report), null);
  }));
test("[#366 RD-02] T-115 only distinct confirmed non-buyers for the sold-out run count", () =>
  example(async (db) => {
    const requests = async () => (await simulate(db, "load")).report.requests;
    const next = async (phone: string, source: "next" | "heart" = "next") =>
      db.transaction(async (tx) => {
        const row = (
          await tx.query<{ run: string; id: string }>(
            "select run,id from rehearsal cross join hd_inventory.restaurants",
          )
        ).rows[0];
        const list = localServices(tx, phone).list;
        await list.join(
          phone,
          source,
          String(row.id),
          true,
          crypto.randomUUID(),
          undefined,
          source === "next" ? String(row.run) : undefined,
        );
        await list.reply(phone, crypto.randomUUID(), "YES");
      });
    await assert.rejects(next("+19725550175"), /Unavailable sold-out run/);
    await simulate(db, "fill");
    await simulate(db, "fill");
    const pending = await simulate(db, "request");
    assert.equal(pending.pending, true);
    assert.equal(pending.report.requests, 0);
    await simulate(db, "yes");
    assert.equal(await requests(), 1);
    await next("+19725550102"); // same number as the first sample request
    await next("+14695550100"); // paid buyer
    await next("+19725550180", "heart");
    assert.equal(await requests(), 1);
    await db.transaction(async (tx) =>
      localServices(tx, "+19725550102").list.reply("+19725550102", crypto.randomUUID(), "STOP"),
    );
    assert.equal(await requests(), 0);
    await next("+19725550175");
    assert.equal(await requests(), 1);
    await db.exec("delete from hd_list.entries");
    assert.equal(await requests(), 0);
    const sample = JSON.stringify((await simulate(db, "load")).report);
    assert.doesNotMatch(sample, /55501|phone|session|browser|customer|token|claim_id|payment_ref/);
    for (const role of ["anon", "authenticated", "service_role"]) {
      assert.equal(
        (
          await db.query<{ allowed: boolean }>(
            "select has_schema_privilege($1,'hd_demand','usage') allowed",
            [role],
          )
        ).rows[0].allowed,
        false,
      );
    }
  }));

test("[#366 RD-01] [#366 RD-02] T-114 T-115 chargeback suppresses export and the next run starts clean", () =>
  example(async (db) => {
    await simulate(db, "fill");
    await simulate(db, "fill");
    await simulate(db, "request");
    assert.equal((await simulate(db, "yes")).report.requests, 1);
    await db.exec(`insert into hd_inventory.fulfilment_effects(effect_key,claim_id,effect)
    select 'chargeback:'||test_session_id,id,'earning_void_or_clawback'
    from hd_inventory.claims where units=1`);
    const result = (await simulate(db, "load")).report;
    assert.equal(result.units, 24);
    assert.equal(cardFacts(result), null);
    await advance(db, { type: "restart" });
    const reports = await db.query<{ requests: number; units: number; shareable: boolean }>(
      "select requests,units,shareable from hd_demand.report join rehearsal on run=run_id order by seq",
    );
    assert.deepEqual(reports.rows, [
      { requests: 1, units: 24, shareable: false },
      { requests: 0, units: 0, shareable: false },
    ]);
  }));

test("[#366 RD-03] T-117 only a staging rehearsal with payments off may show demand", () => {
  assert.equal(rehearsalAllowed({ HELLODROP_ENV: "staging", LIVE_PAYMENTS: "off" }), true);
  for (const mode of ["off", "owner_only", "on"]) {
    assert.equal(rehearsalAllowed({ HELLODROP_ENV: "production", LIVE_PAYMENTS: mode }), false);
    if (mode !== "off")
      assert.equal(rehearsalAllowed({ HELLODROP_ENV: "staging", LIVE_PAYMENTS: mode }), false);
  }
});
