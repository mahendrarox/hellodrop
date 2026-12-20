import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { feedTestAllowed, rehearsalSchema } from "../../lib/rehearsal/schema";
import { offerFor, timerText, available } from "../../lib/rehearsal/offers";
import { initialize, advance } from "../../lib/rehearsal/engine";
import { FIXTURE_NOW } from "../../lib/feed/fixtures";

test("[#368 RD-01] [#368 RD-02] D-16 O-10 T-70 trusted selection, cutoff and disabled settings", () => {
  const env = { HELLODROP_ENV: "staging", LIVE_PAYMENTS: "off" };
  assert.ok(feedTestAllowed(env));
  for (const bad of [
    { HELLODROP_ENV: "production" },
    { DEALSPRO_ENV: "production" },
    { LIVE_PAYMENTS: "on" },
    { LIVE_PAYMENTS: "owner_only" },
    { LIVE_PAYMENTS: "OFF" },
    { CLAIMS_PAUSED: "on" },
    { CLAIMS_PAUSED: "unknown" },
  ])
    assert.equal(feedTestAllowed({ ...env, ...bad }), false);
  for (const id of ["pizza", "dim-sum", "", ["taco", "biryani"], "retired-taco", "__proto__", "missing"])
    assert.equal(offerFor(id), undefined);
  const dish = offerFor("thali")!;
  assert.equal(dish.stock, 6);
  assert.equal(dish.run.price_cents, 2400);
  const end = Date.parse(dish.run.closes_at);
  assert.ok(available(dish.run, end - 1));
  assert.equal(available(dish.run, end), false);
  for (const denied of [
    { approved_by: null },
    { approved_at: null },
    { held_units: 6 },
    { cancelled_at: "cancelled" },
  ])
    assert.equal(available({ ...dish.run, ...denied }, FIXTURE_NOW), false);
  assert.equal(timerText(90061000), "1d 01:01:01");
  assert.equal(timerText(1), "00:00:01");
  assert.equal(timerText(-1), "00:00:00");
});

test("[#368 RD-02] [#368 RD-03] C-1 E-1 selected restaurant and current price are used by the ledger", async () => {
  const db = new PGlite();
  const choice = { ...offerFor("goat-biryani")!, deadline: Date.now() + 3600000 };
  try {
    await initialize(db, rehearsalSchema(), choice);
    const order = { type: "reserve", units: 1, consent: false } as const;
    await assert.rejects(
      advance(db, order, undefined, { ...choice, deadline: Date.now() - 1 }),
      /Drop closed/,
    );
    await assert.rejects(advance(db, order, undefined, { ...choice, id: "taco" }), /Different saved offer/);
    const { snapshot: h } = await advance(db, order, undefined, choice);
    assert.equal(h.available, 6);
    assert.equal(h.price, 2900);
    const paid = (await advance(db, { type: "pay" }, h.run, choice)).snapshot;
    assert.equal(paid.gross, 2900);
    assert.equal(paid.fee, 150);
    assert.equal(paid.restaurant, 2465);
    assert.equal(paid.handle, "marco");
    assert.deepEqual(
      (
        await db.query(
          "select r.name,b.name as dish,b.use_window_text from hd_inventory.restaurants r cross join hd_inventory.drop_runs b",
        )
      ).rows,
      [{ name: "The Dum House", dish: "Goat Dum Biryani", use_window_text: "Fri, 6–8 PM" }],
    );
  } finally {
    await db.close();
  }
});
