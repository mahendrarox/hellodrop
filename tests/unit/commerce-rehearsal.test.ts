import { createHmac, randomUUID, createHash } from "node:crypto";
import { stripeTestProvider, startTestCheckout } from "../../lib/commerce/test-checkout-candidate";
import { sqlCheckoutCandidate } from "../../lib/commerce/sql-checkout-store-candidate";
import { ingestWebhook, paymentCandidate } from "../../lib/commerce/payment-pass-candidate";
import { privatePassQr, passUrl } from "../../lib/commerce/private-pass";
import jsQR from "jsqr";
import { PNG } from "pngjs";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setupRedemptionFixture } from "./redemption-refund-fixture";
import { testOperations } from "../../lib/commerce/settlement-candidate";
import { cashierCandidate } from "../../lib/commerce/redemption-refund-candidate";
const dir = mkdtempSync(join(tmpdir(), "hd-361-"));
const open = (username = "postgres") => new PGlite({ dataDir: dir, database: "template1", username });
let db = open();
const q = (sql: string, params?: unknown[]) => db.query<Record<string, unknown>>(sql, params);
const val = async (sql: string, ...params: unknown[]) => (await q(sql, params)).rows[0]?.v;
const ops = testOperations({ query: q }, { query: q }),
  payment = paymentCandidate({ query: q }),
  cashier = cashierCandidate({ query: q });
const login = async (role: string, fn: () => Promise<void>) => {
  await db.close();
  db = open(role);
  try {
    await fn();
  } finally {
    await db.close();
    db = open();
  }
};
const asAdmin = (fn: () => Promise<void>) => login("test_refund_admin", fn);
let run: string;
before(async () => {
  const files = [
    "001_inventory",
    "002_reservations",
    "003_payment_passes",
    "004_redemption_refunds",
    "005_settlement",
  ];
  const ddl = files.map((f) => readFileSync("db/candidates/" + f + ".sql", "utf8")).join("\n");
  await db.exec("create role anon;create role authenticated;create role service_role bypassrls;");
  await db.exec(
    ddl +
      setupRedemptionFixture
        .replace("18 seconds", "1 day")
        .replace(
          "now()+interval '1 day',\n now()+interval '2 days'",
          "now()+interval '36 hours',\n now()+interval '2 days'",
        ) +
      "grant execute on function hd_inventory.admin_start_test_settlement(uuid) to test_refund_admin;",
  );
  const offer = (
    await q(`select r.id,r.offer_version from hd_inventory.drop_runs r
    join hd_inventory.drops d on d.id=r.drop_id where d.slug='second-tray'`)
  ).rows[0];
  run = String(offer.id);
  for (const [role, action] of [
    ["test_restaurant", "confirm"],
    ["test_founder", "authorize"],
  ]) {
    await login(role, async () => {
      await q("select hd_inventory." + action + "_offer($1,$2)", [run, offer.offer_version]);
    });
  }
  // Move clocks only on disposable, synthetic offers. Production DDL leaves guards intact.
  await db.exec(
    "alter table hd_inventory.drop_runs disable trigger user;update hd_inventory.drop_runs set opens_at=now()-interval '7 days';alter table hd_inventory.drop_runs enable trigger user;update hd_inventory.checkout_control set test_enabled=true,paused=false",
  );
});
after(async () => {
  try {
    await db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
async function windowFor(run: string, hoursSinceEnd: number) {
  await db.exec("alter table hd_inventory.drop_runs disable trigger user");
  try {
    await q(
      "update hd_inventory.drop_runs set closes_at=now()-make_interval(hours=>$2+4),use_starts_at=now()-make_interval(hours=>$2+2),use_ends_at=now()-make_interval(hours=>$2) where id=$1",
      [run, hoursSinceEnd],
    );
  } finally {
    await db.exec("alter table hd_inventory.drop_runs enable trigger user");
  }
}
test("[#361 RD-03] X-7 T-33 T-34 R-14 one disposable run and one connected test order through settlement", async () => {
  const browserHash = createHash("sha256").update("isolated").digest("hex");
  const env = { HELLODROP_ENV: "staging", LIVE_PAYMENTS: "on", STRIPE_SECRET_KEY: "sk_test_synthetic" };
  const buyer = { runId: run, requestId: randomUUID(), phone: "+12025550138", browserHash, units: 2 };
  const store = sqlCheckoutCandidate({ query: q }, { query: q });
  let calls = 0,
    id = "";
  const url = "https://checkout.stripe.com/c/pay/cs_test_integrated";
  const mock = stripeTestProvider(env, "https://example.invalid", async (_, init) => {
    calls++;
    const fields = init!.body as URLSearchParams;
    id = fields.get("client_reference_id")!;
    assert.ok(id);
    assert.equal(new Headers(init!.headers).get("Idempotency-Key"), id);
    assert.equal(fields.get("metadata[claim_id]"), id);
    assert.equal(fields.get("line_items[0][quantity]"), "2");
    assert.equal(fields.get("line_items[0][price_data][unit_amount]"), "2500");
    return Response.json({
      id: "cs_test_integrated",
      mode: "payment",
      status: "open",
      payment_status: "unpaid",
      livemode: false,
      amount_total: 5000,
      currency: "usd",
      client_reference_id: id,
      metadata: { claim_id: id },
      url,
    });
  });
  for (let i = 0; i < 2; i++) assert.equal(await startTestCheckout(env, buyer, store, mock), url);
  assert.equal(calls, 1);
  assert.equal(await val("select held_units v from hd_inventory.drop_runs where id=$1", run), 2);
  const t = Math.floor(Date.now() / 1000),
    secret = "whsec_synthetic_fixture_only";
  const raw = Buffer.from(
    JSON.stringify({
      id: "evt_integrated",
      livemode: false,
      type: "checkout.session.completed",
      created: t,
      data: {
        object: {
          object: "checkout.session",
          id: "cs_test_integrated",
          livemode: false,
          status: "complete",
          mode: "payment",
          payment_status: "paid",
          payment_intent: "pi_integrated",
          client_reference_id: id,
          metadata: { claim_id: id },
          amount_total: 5000,
          currency: "usd",
        },
      },
    }),
  );
  const signature =
    "t=" +
    t +
    ",v1=" +
    createHmac("sha256", secret)
      .update(t + ".")
      .update(raw)
      .digest("hex");
  for (let i = 0; i < 2; i++)
    assert.equal(
      await payment.process(await ingestWebhook(env, secret, raw, signature, payment)),
      "fulfilled",
    );
  assert.deepEqual(
    (await q("select held_units,paid_units from hd_inventory.drop_runs where id=$1", [run])).rows,
    [{ held_units: 0, paid_units: 2 }],
  );
  const passes = await payment.myPasses(browserHash);
  assert.equal(passes.length, 1);
  const token = (passes[0] as { token: string }).token;
  const png = PNG.sync.read(
    Buffer.from((await privatePassQr("https://example.invalid", token)).split(",")[1], "base64"),
  );
  const decoded = jsQR(new Uint8ClampedArray(png.data), png.width, png.height)!.data;
  assert.equal(decoded, passUrl("https://example.invalid", token));
  const scanned = new URL(decoded).pathname.split("/").pop()!;
  await windowFor(run, -1);
  await login("test_cashier", async () => {
    const pickup = await cashier.redeem(scanned);
    assert.equal(pickup.status, "used");
    assert.equal(pickup.units, 2);
    assert.equal((await cashier.redeem(scanned)).status, "already_used");
  });
  await windowFor(run, 49);
  const sid = String(await ops.prepare(run));
  assert.equal(
    await ops.importSnapshot({
      run,
      complete: true,
      livemode: false,
      payments: [
        {
          currency: "usd",
          refunded: 0,
          chargeback: 0,
          session: "cs_test_integrated",
          intent: "pi_integrated",
          amount: 5000,
          processing: 175,
        },
      ],
    }),
    true,
  );
  await asAdmin(async () => assert.equal(await ops.start(run), "sending"));
  assert.equal(await ops.simulate(sid), "accepted");
  for (let i = 0; i < 2; i++) assert.equal(await ops.reconcile(sid), "completed");
  assert.equal(await val("select count(*)::int v from hd_inventory.test_transfers"), 1);
  assert.equal(await val("select cents v from hd_inventory.test_transfers"), 4250);
  assert.equal(await val("select count(*)::int v from hd_inventory.test_statement_outbox"), 1);
});
