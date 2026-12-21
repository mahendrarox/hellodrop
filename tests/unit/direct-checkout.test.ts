import { test } from "node:test";
import assert from "node:assert/strict";
import { fixturePhone, type BuyerStore } from "../../lib/commerce/direct-checkout";
import { startBuyer } from "../../scripts/direct-checkout/server";
import { disposableCheckout } from "../../scripts/direct-checkout/database";

const first = "202-555-0100";
const second = "202-555-0101";
const valid = { phone: first, units: 1 };

async function browser(origin: string) {
  const response = await fetch(origin + "/offer");
  const cookie = response.headers.get("set-cookie")!;
  assert.match(cookie, /HttpOnly; SameSite=Strict/);
  assert.match(response.headers.get("cache-control")!, /no-store/);
  const session = cookie.split(";")[0];
  return {
    initial: await response.json(),
    async read() {
      const res = await fetch(origin + "/offer", { headers: { cookie: session } });
      return { status: res.status, body: await res.json() };
    },
    async post(body: unknown, source = origin, token = session) {
      const res = await fetch(origin + "/hold", { method: "POST", body: JSON.stringify(body),
        headers: { "Content-Type": "application/json", origin: source, cookie: token } });
      return { status: res.status, body: await res.json() };
    }
  };
}

test("[#385 RD-01] C-4 C-26 T-26 reject real contacts, forged prices, roles, origins and cookies before SQL", async () => {
  assert.equal(fixturePhone("+1 (202) 555-0199"), "+12025550199");
  assert.equal(fixturePhone("2025550200"), undefined);
  let writes = 0;
  const store: BuyerStore = {
    async read() { throw new Error("private database diagnostic"); },
    async reserve() { writes++; }
  };
  const app = await startBuyer(store);
  try {
    const buyer = await browser(app.origin);
    assert.deepEqual(buyer.initial, { error: "unavailable" });
    assert.equal((await buyer.post(valid, "https://other.invalid")).status, 403);
    assert.equal((await buyer.post(valid, app.origin, "hd_buyer=" + "0".repeat(64) + "." + "0".repeat(64))).status, 403);
    for (const patch of [{ phone: "2025550200" }, { units: 0 }, { units: 1.5 }, { units: 5 },
      { via: "creator" }, { cents: 1 }, { actor: "cashier" }, { browserHash: "other" }])
      assert.equal((await buyer.post({ ...valid, ...patch })).status, 400);
    for (const path of ["/cashier", "/earnings", "/refund", "/?via=marco"])
      assert.equal((await fetch(app.origin + path)).status, 404);
    assert.equal(writes, 0);
  } finally { await app.close(); }
});

if (process.env.GITHUB_ACTIONS === "true" || process.env.INVENTORY_NATIVE_TEST === "1") {
  test("[#385 RD-02] [#385 RD-03] C-7 C-8 C-9 C-11 T-20 T-23 T-26 T-42 separate PostgreSQL sessions race via HTTP", async t => {
    const db = await disposableCheckout();
    t.after(() => db.close());
    const app = await startBuyer(db.store);
    t.after(() => app.close());
    const [a, b, c] = await Promise.all([browser(app.origin), browser(app.origin), browser(app.origin)]);
    assert.equal(a.initial.free, 5);
    assert.equal(a.initial.own, null);
    const request = { phone: first, units: 4 };
    const retry = await Promise.all([a.post(request), a.post(request)]);
    assert.equal(retry[0].status, 200);
    assert.deepEqual(retry[1], retry[0]);
    assert.equal(retry[0].body.own.units, 4);
    assert.equal(retry[0].body.free, 1);
    assert.deepEqual(Object.keys(retry[0].body.own).sort(), ["expiresAt", "pending", "units"]);
    assert.equal((await a.post({ phone: second, units: 1 })).status, 409);
    assert.deepEqual(await b.post({ phone: "+1 (202) 555-0100", units: 1 }),
      { status: 409, body: { error: "wait" } });
    assert.equal((await b.read()).body.own, null);
    assert.equal((await b.read()).body.free, 1);
    assert.equal(await db.fixtureSql("select count(*) from hd_inventory.claims;"), "1");

    const race = await Promise.all([b.post({ phone: second, units: 1 }), c.post({ phone: "2025550102", units: 1 })]);
    assert.deepEqual(race.map(r => r.status).sort(), [200, 409]);
    assert.deepEqual(race.find(r => r.status === 409)?.body, { error: "capacity" });
    assert.equal(await db.fixtureSql("select count(*),sum(units),count(attributed_creator_id),count(visit_id),count(test_session_id) from hd_inventory.claims;"), "2|5|0|0|0");
    const fresh = await browser(app.origin);
    assert.equal(fresh.initial.free, 0);
    assert.equal(fresh.initial.soldOut, false);
    assert.equal(fresh.initial.own, null);

    // Age a fixture in the private cluster without waiting five minutes.
    await db.fixtureSql("update hd_inventory.claims set created_at=created_at-interval '6 minutes', hold_expires_at=hold_expires_at-interval '6 minutes' where units=4;");
    assert.equal((await a.read()).body.own.pending, true);
    assert.equal((await a.post(request)).status, 409);
    assert.equal((await fresh.read()).body.free, 0);
    assert.equal((await fresh.post({ phone: "2025550103", units: 1 })).body.error, "capacity");
    await db.fixtureSql("update hd_inventory.checkout_control set paused=true;");
    assert.deepEqual(await b.read(), { status: 409, body: { error: "paused" } });
    assert.equal((await fresh.post({ phone: "2025550103", units: 1 })).body.error, "paused");
  });
}
