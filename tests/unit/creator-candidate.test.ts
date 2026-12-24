import "./creator-concurrency";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { setupRedemptionFixture } from "./redemption-refund-fixture";
import { hashBrowser, pilot, queries } from "../../lib/creators/candidate";
import { operator } from "../../lib/creators/operations";
import { normalizeTag, kit } from "../../lib/creators/links";
import { paymentCandidate } from "../../lib/commerce/payment-pass-candidate";
import { stripeTestProvider, type HeldClaim } from "../../lib/commerce/test-checkout-candidate";
const db = new PGlite(),
  q = queries(db);
const site = pilot(db, { HELLODROP_ENV: "staging", CREATOR_PROGRAM_ENABLED: "on" });
const staff = randomUUID(),
  ops = operator(db, staff);
const marco = randomUUID(),
  dev = randomUUID(),
  priya = randomUUID();
let area: string, run: string[], drop: string[], marcoId: string, devId: string;
const phone = (i: number) => "+121455501" + String(i).padStart(2, "0");
const path = "/@marco/family-tray";
async function login(browser: string, n: number) {
  await q.rows(
    "insert into hd_list.customers(phone,verified_at) values($1,now()) on conflict do nothing",
    phone(n),
  );
  await q.rows(
    "insert into hd_list.sessions select $1,id,now(),now()+interval '1 day' from hd_list.customers where phone=$2",
    browser,
    phone(n),
  );
}
async function click(b: string, url = path) {
  const ticket = await site.qualify(b, url, "external");
  return site.open(b, url, ticket, "instagram", "story", "video_1");
}
const hold = async (b: string, n: number, i: number, key: string = randomUUID(), units = 1) =>
  (
    await q.must(
      "select hd_inventory.reserve_test_hold($1,$2,$3,$4,$5) c",
      run[i],
      phone(n),
      await hashBrowser(b),
      key,
      units,
    )
  ).c as HeldClaim;
const earning = (id: string) => q.one("select * from hd_creator.earnings where claim=$1", id);
const payment = paymentCandidate(db);
async function pay(c: HeldClaim) {
  const k = c.id.replaceAll("-", "");
  const e = {
    id: "evt_" + k,
    kind: "paid" as const,
    livemode: false as const,
    claimId: c.id,
    sessionId: "cs_test_" + k,
    intentId: "pi_" + k,
    amountCents: c.units * c.unitCents,
    currency: "usd",
    completedAt: new Date(Math.floor(Date.now() / 1000) * 1000).toISOString(),
  };
  assert.equal(await payment.process(await payment.enqueue(e)), "fulfilled");
  assert.equal(await payment.process(await payment.enqueue(e)), "fulfilled");
}
async function use(c: HeldClaim) {
  await q.rows("update hd_inventory.claims set state='used' where id=$1", c.id);
  await q.rows(
    "insert into hd_inventory.redemption_records(claim_id,pickup_at,actor_id,offline) values($1,now(),$2,false)",
    c.id,
    staff,
  );
  await ops.refresh();
  assert.notEqual((await earning(c.id)).state, "payable");
  const sale = await q.must("select run_id from hd_inventory.claims where id=$1", c.id);
  await q.rows(
    `insert into hd_inventory.test_exports(run_id,rows_json)
 select c.run_id,jsonb_agg(jsonb_build_object('session',p.session_id,'intent',p.intent_id,'currency','usd',
 'amount',p.amount_cents,'refunded',0,'processing',103,'chargeback',0))
 from hd_inventory.test_payments p join hd_inventory.claims c on c.id=p.claim_id where c.run_id=$1 group by c.run_id
 on conflict(run_id) do update set rows_json=excluded.rows_json,observed_at=now()`,
    sale.run_id,
  );
  await ops.refresh();
}
before(async () => {
  const ddl = [
    "001_inventory",
    "002_reservations",
    "003_payment_passes",
    "004_redemption_refunds",
    "005_settlement",
    "006_droplist",
    "007_creators",
  ]
    .map((f) => readFileSync("db/candidates/" + f + ".sql", "utf8"))
    .join("\n");
  await db.exec("create role anon;create role authenticated;create role service_role bypassrls;");
  await db.exec("begin;" + ddl + " rollback;");
  await db.exec(ddl + setupRedemptionFixture);
  // Synthetic offers replace external approvals only inside this disposable database.
  await db.exec(`alter table hd_inventory.drop_runs disable trigger user;
 update hd_inventory.drop_runs set opens_at=now()-interval '1 day',quantity=case when quantity=5 then 15 else quantity end,
 confirmed_version=offer_version,confirmed_by='seller',confirmed_at=now(),confirmation_channel='link',
 approved_version=offer_version,approved_at=now(),approved_by='owner';
 alter table hd_inventory.drop_runs enable trigger user;
 update hd_inventory.checkout_control set test_enabled=true,paused=false;
 update hd_creator.control set enabled=true;insert into hd_creator.markets select id,'DFW' from hd_inventory.areas;`);
  await q.rows("insert into hd_creator.staff values($1,'founder')", staff);
  area = String((await q.must("select id from hd_inventory.areas")).id);
  const rs = await q.rows("select id,drop_id from hd_inventory.drop_runs order by quantity,id");
  run = rs.map((x) => String(x.id));
  drop = rs.map((x) => String(x.drop_id));
  for (let i = 0; i < rs.length; i++)
    await ops.publishTerms(run[i], ["TACO", "TRAY", "PIES", "TASTE", "BUNS"][i], 103, "Original", false);
  for (const [i, b] of [marco, dev, priya].entries()) {
    await login(b, i);
    const name = ["marco", "dev", "priya"][i];
    const id = await site.signup(b, name, name, name, area, true);
    if (i === 0) marcoId = id;
    if (i === 1) devId = id;
    assert.ok((await click(b, "/@" + name)).redirect);
    await ops.approve(id, ["DFW"], "pilot-v1");
  }
  await site.tag(marco, run[0]);
  await site.tag(dev, run[0]);
  await site.tag(marco, run[1]);
});
after(() => db.close());
test("[#324 RD-01] K-1 K-3 K-9 T-52 T-54 T-60 T-61 T-90 T-110 trusted links, slot cap, approval and disclosure", async () => {
  assert.throws(() => pilot(db, { HELLODROP_ENV: "production", CREATOR_PROGRAM_ENABLED: "on" }));
  assert.equal(normalizeTag(["abc", "dev"]), null);
  assert.equal(kit("Marco", "family-tray", "TRAY").drop, path);
  assert.equal((await site.catalog(dev)).length, 5);
  await assert.rejects(site.tag(priya, run[0]), /Full/);
  await assert.rejects(
    q.rows("update hd_creator.keywords set keyword='TACO' where drop_id=$1", drop[1]),
    /unique/,
  );
  assert.equal((await click(randomUUID(), "/@priya/family-tray")).redirect, "/north/seller/family-tray");
  const file = {
    kind: "website" as const,
    asset: "v1",
    bytes: 1000000,
    width: 360,
    height: 640,
    seconds: 8,
    authentic: true,
    disclosed: false,
  };
  const id = await site.upload(marco, drop[0], file);
  assert.equal((await click(randomUUID())).feed?.[0].video, null);
  await assert.rejects(site.upload(marco, drop[0], { ...file, kind: "social", seconds: 15 }));
  await assert.rejects(site.upload(marco, drop[0], { ...file, seconds: 15 }));
  const social = await site.upload(marco, drop[0], { ...file, kind: "social", seconds: 15, disclosed: true });
  await ops.review(social, true);
  await ops.review(id, true);
  const b = randomUUID(),
    v = await click(b);
  assert.equal(v.feed?.[0].video, "v1");
  assert.equal((await click(b, "/@marco")).feed?.length, 2);
  assert.ok(v.cookies?.every((c) => c.includes("Secure; HttpOnly; SameSite=Lax")));
  assert.equal(await site.fallback(b, v.visit!), true);
  assert.equal(await site.fallback(randomUUID(), v.visit!), false);
});
test("[#324 RD-01] A-1 A-2 A-3 A-7 A-8 T-53 T-55 T-56 T-106 T-107 latest click, hold retry, release, exact expiry and no fallback", async () => {
  const b = randomUUID(),
    key = randomUUID();
  await click(b);
  const ticket = await site.qualify(b, "/@dev", "external");
  const latest = await site.open(b, "/@dev", ticket, "instagram");
  assert.equal((await site.open(b, "/@dev", ticket, "instagram")).visit, undefined);
  for (const cause of ["reload", "internal", "bot", "prefetch", "direct"] as const)
    assert.equal(await site.qualify(b, path, cause), null);
  const h = await hold(b, 5, 2, key);
  assert.equal(h.referral?.attributed_creator_id, devId);
  assert.equal((await hold(b, 5, 2, key)).id, h.id);
  assert.equal((await hold(b, 5, 1)).referral, undefined);
  await q.rows("select hd_inventory.attach_test_session($1,'cs_test_exp',null)", h.id);
  await q.rows("select hd_inventory.release_expired_test_session($1,'cs_test_exp')", h.id);
  assert.equal((await hold(b, 5, 3)).referral?.visit_id, latest.visit);
  for (const [n, minutes] of [
    [6, 1439],
    [7, 1440],
    [8, 5760],
  ]) {
    const x = randomUUID(),
      visit = await click(x);
    await q.rows(
      "update hd_creator.visits set qualified_at=now()-make_interval(mins=>$2) where id=$1",
      visit.visit,
      minutes,
    );
    assert.equal(!!(await hold(x, n, 1)).referral, minutes < 1440);
  }
  const x = randomUUID();
  await click(x);
  await click(x, "/@dev");
  await q.rows("update hd_creator.markets set metro='Austin'");
  try {
    assert.equal((await hold(x, 9, 2)).referral, undefined);
  } finally {
    await q.rows("update hd_creator.markets set metro='DFW'");
  }
});
test("[#324 RD-01] A-6 X-25 T-57 T-89 cross-device requires two verified sessions and matching identity", async () => {
  const a = randomUUID(),
    b = randomUUID();
  await click(a);
  await click(b, "/@dev");
  await login(a, 10);
  assert.equal((await hold(a, 10, 1)).referral?.attributed_creator_id, marcoId);
  await login(b, 10);
  assert.equal((await hold(a, 10, 2)).referral?.attribution_source, "verified");
  await click(marco);
  await hold(marco, 11, 1);
  const outsider = randomUUID();
  await login(outsider, 11);
  assert.equal((await hold(outsider, 11, 2)).referral, undefined);
});
test("[#324 RD-02] A-13 E-1 E-5 E-7 T-59 T-63 T-64 T-65 T-91 T-107 T-108 T-111 redemption, verified new and returning, payout crash and clawback", async () => {
  const b = randomUUID();
  await login(b, 15);
  await click(b);
  const c = await hold(b, 15, 1, randomUUID(), 2);
  await pay(c);
  assert.equal((await earning(c.id)).cents, 150);
  assert.equal((await earning(c.id)).state, "pending");
  await use(c);
  assert.equal((await earning(c.id)).state, "payable");
  assert.equal((await hold(b, 15, 2)).referral, undefined);
  await click(b);
  const d = await hold(b, 15, 3);
  await pay(d);
  assert.equal((await earning(d.id)).cents, 75);
  const week = String((await q.must("select date_trunc('week',now())::date::text w")).w);
  await q.rows("update hd_inventory.test_exports set observed_at=now()-interval '16 minutes'");
  assert.equal(await ops.prepare(marcoId, week), null);
  await q.rows("update hd_inventory.test_exports set observed_at=now()");
  const p = await ops.prepare(marcoId, week);
  assert.equal(p?.cents, 150);
  const id = String(p?.id),
    receipt = { key: id, cents: 150, reference: "test_manual01" };
  assert.equal((await ops.prepare(marcoId, week))?.id, id);
  assert.equal(await ops.reconcile(id, { ...receipt, status: "unknown" }), "sending");
  assert.equal(await ops.reconcile(id, { ...receipt, status: "unpaid" }), "failed");
  assert.equal((await earning(c.id)).state, "payable");
  assert.equal((await ops.prepare(marcoId, week))?.id, id);
  assert.equal(await ops.reconcile(id, { ...receipt, status: "paid" }), "paid");
  assert.equal(await ops.reconcile(id, { ...receipt, status: "paid" }), "paid");
  await q.rows("select hd_creator.reverse_earning($1,'refund')", c.id);
  await q.rows("select hd_creator.reverse_earning($1,'refund')", c.id);
  assert.equal((await q.must("select sum(cents)::int cents from hd_creator.adjustments")).cents, -150);
  await assert.rejects(q.rows("update hd_inventory.claims set visit_id=null where id=$1", c.id), /Immutable/);
  const report = await site.dashboard(marco);
  assert.equal(report.history.length, 1);
  assert.equal((await site.dashboard(dev)).history.length, 0);
  assert.ok(!JSON.stringify(report).includes(phone(15)));
  await assert.rejects(site.dashboard(randomUUID()));
  assert.ok((await ops.summary()).length);
  assert.equal((await ops.windows()).length, 6);
  await use(d);
  const fresh = randomUUID();
  await login(fresh, 16);
  await click(fresh);
  const next = await hold(fresh, 16, 3);
  await pay(next);
  await use(next);
  const nextWeek = String((await q.must("select (date_trunc('week',now())::date+7)::text w")).w);
  const adjusted = await ops.prepare(marcoId, nextWeek);
  assert.equal(adjusted?.cents, 75); // 150 new + 75 returning - 150 prior reversal
  assert.equal((await ops.prepare(marcoId, nextWeek))?.id, adjusted?.id);
  await assert.rejects(ops.reconcile(String(adjusted?.id), { ...receipt, status: "paid" }), /Unmatched/);
  await assert.rejects(operator(db, randomUUID()).summary());
  for (const role of ["anon", "authenticated", "service_role", "test_cashier"])
    assert.equal((await q.must("select has_schema_privilege($1,'hd_creator','usage') ok", role)).ok, false);
});
test("[#324 RD-02] A-11 A-14 E-1 T-58 T-59 T-108 self, duplicate, ambiguous identity, failed review and checkout metadata", async () => {
  const me = randomUUID();
  await click(me);
  const own = await hold(me, 0, 0);
  await pay(own);
  assert.equal((await earning(own.id)).reason, "self_claim");
  const b = randomUUID();
  await click(b);
  const pending = await hold(b, 23, 1);
  const fake: typeof fetch = async (_url, init) => {
    const body = init?.body as URLSearchParams;
    assert.equal(body.get("metadata[visit_id]"), pending.referral?.visit_id);
    assert.equal(body.get("payment_intent_data[metadata][fee_repeat]"), "75");
    return Response.json({
      id: "cs_test_meta01",
      mode: "payment",
      livemode: false,
      amount_total: 2500,
      currency: "usd",
      payment_status: "unpaid",
      status: "open",
      url: "https://checkout.stripe.com/c/pay/cs_test_meta01",
      metadata: { claim_id: pending.id, ...pending.referral },
      client_reference_id: pending.id,
    });
  };
  await stripeTestProvider(
    { HELLODROP_ENV: "staging", STRIPE_SECRET_KEY: "sk_test_fixture" },
    "https://example.invalid",
    fake,
  ).create(pending);
  await pay(pending);
  assert.equal((await earning(pending.id)).state, "held");
  await assert.rejects(ops.decide(pending.id, true, ""));
  assert.equal((await earning(pending.id)).state, "held");
  await ops.decide(pending.id, false, "Unverified");
  assert.equal((await earning(pending.id)).state, "void");
  await click(b, "/@dev");
  const split = await hold(b, 23, 1);
  await pay(split);
  assert.equal(await earning(split.id), undefined);
  assert.ok(await q.one("select 1 from hd_creator.duplicates where claim=$1", split.id));
});
test("[#324 RD-02] E-3 E-4 T-63 T-67 unused pass, refunded progress and suspension stop further credit", async () => {
  const b = randomUUID();
  await login(b, 27);
  await click(b, "/@dev");
  const c = await hold(b, 27, 4);
  await pay(c);
  await db.exec("alter table hd_inventory.drop_runs disable trigger user");
  try {
    await q.rows(
      `update hd_inventory.drop_runs set opens_at=now()-interval '4 days',closes_at=now()-interval '3 days',
   use_starts_at=now()-interval '2 days',use_ends_at=now()-interval '25 hours' where id=$1`,
      run[4],
    );
  } finally {
    await db.exec("alter table hd_inventory.drop_runs enable trigger user");
  }
  await ops.refresh();
  assert.equal((await earning(c.id)).state, "void");
  await click(b, "/@dev");
  const d = await hold(b, 27, 2);
  await pay(d);
  await q.rows(
    "insert into hd_inventory.fulfilment_effects values('test-refund',$1,'earning_void_or_clawback')",
    d.id,
  );
  assert.equal((await earning(d.id)).state, "void");
  await click(b, "/@dev");
  const e = await hold(b, 27, 3);
  await pay(e);
  await ops.suspend(devId, "pilot ended");
  assert.equal((await earning(e.id)).state, "void");
  assert.ok((await click(b, "/@dev")).redirect);
  assert.equal((await hold(randomUUID(), 28, 2)).referral, undefined);
});
test("[#324 RD-01] K-5 K-10 T-62 T-66 T-92 T-109 persistent tags, new schedule, price review and margin gate", async () => {
  await db.exec("alter table hd_inventory.drop_runs disable trigger user");
  let next: string;
  try {
    await q.rows("update hd_inventory.drop_runs set closes_at=now()-interval '1 hour' where id=$1", run[0]);
    next = String(
      (
        await q.must(
          `insert into hd_inventory.drop_runs(drop_id,run_number,name,description,includes,allergens,price_cents,quantity,
   opens_at,closes_at,use_starts_at,use_ends_at,use_window_text,prep_lead_minutes,video_url,poster_url)
   select drop_id,2,name,description,includes,allergens,3200,6,now()+interval '1 hour',now()+interval '1 day',use_starts_at,
    use_ends_at,use_window_text,prep_lead_minutes,video_url,poster_url from hd_inventory.drop_runs where id=$1 returning id`,
          run[0],
        )
      ).id,
    );
    await q.rows(
      `update hd_inventory.drop_runs set confirmed_version=offer_version,confirmed_by='seller',confirmed_at=now(),confirmation_channel='link',
     approved_version=offer_version,approved_at=now(),approved_by='owner' where id=$1`,
      next,
    );
  } finally {
    await db.exec("alter table hd_inventory.drop_runs enable trigger user");
  }
  await assert.rejects(ops.publishTerms(next, "TACO", 400, "Larger batch price", false), /budget/);
  await ops.publishTerms(next, "TACO", 400, "New pickup and price", false, { note: "Pilot", budget: 420 });
  await ops.publishTerms(next, "TACO", 400, "New pickup and price", false, { note: "Pilot", budget: 420 });
  const visit = await click(randomUUID());
  assert.equal(visit.feed?.[0].video, null);
  assert.equal(visit.feed?.[0].run_id, next);
  assert.ok(visit.visit);
  await assert.rejects(site.tag(priya, next), /Full/);
  assert.equal((await q.must("select count(*)::int n from hd_creator.notices where run_id=$1", next)).n, 1);
  await site.confirm(marco, next);
  await site.remove(marco, drop[0]);
  assert.ok((await click(randomUUID())).redirect);
});
