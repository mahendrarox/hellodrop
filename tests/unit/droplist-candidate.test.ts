import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { setupRedemptionFixture } from "./redemption-refund-fixture";
import { testDropList } from "../../lib/droplist/candidate";
import {
  disclosure,
  passPrompt,
  prompt,
  samplePhone,
  splitDisclosureForLinks,
  stoppedCopy,
} from "../../lib/droplist/copy";

const db = new PGlite();
const phone = (n: number) => "+121455501" + String(n).padStart(2, "0");
const env = {
  HELLODROP_ENV: "staging",
  HELLODROP_ALLOW_SMS: "true",
  DROPLIST_ENABLED: "on",
  HELLODROP_ALLOW_TRANSACTIONAL_SMS: "true",
  HELLODROP_ALLOW_AUTH_SMS: "true",
  HELLODROP_ALLOW_MARKETING_SMS: "true",
  HELLODROP_SMS_ALLOWLIST: Array.from({ length: 40 }, (_, i) => phone(i)).join(","),
};
const service = testDropList(db, env);
const rows = async (sql: string, ...args: unknown[]) =>
  (await db.query<Record<string, unknown>>(sql, args)).rows;
const val = async (sql: string, ...args: unknown[]) => Object.values((await rows(sql, ...args))[0])[0];
const messages = (p: string) =>
  rows(
    "select m.* from hd_list.messages m join hd_list.customers u on m.customer=u.id where phone=$1 order by sent_at",
    p,
  );
const entries = (p: string) =>
  rows(
    "select e.* from hd_list.entries e join hd_list.customers u on e.customer=u.id where phone=$1 order by scope",
    p,
  );
const reply = (p: string, word = "YES") => service.reply(p, randomUUID(), word);
let area: string, other: string, seller: string, runs: string[];
const atHour = async (h: number) => {
  // Fixed local wall hour relative to the test server clock, independent of CI's TZ.
  const zone = String(
    await val(
      "select 'Etc/GMT'||case when n>0 then '+' else '' end||n from (select ((extract(hour from now() at time zone 'UTC')::int-$1+36)%24)-12 n) x",
      h,
    ),
  );
  await rows("update hd_inventory.areas set time_zone=$1", zone);
};
before(async () => {
  const ddl = [
    "001_inventory",
    "002_reservations",
    "003_payment_passes",
    "004_redemption_refunds",
    "005_settlement",
    "006_droplist",
  ]
    .map((f) => readFileSync("db/candidates/" + f + ".sql", "utf8"))
    .join("\n");
  await db.exec("create role anon;create role authenticated;create role service_role bypassrls;");
  await db.exec("begin;" + ddl + " rollback;");
  assert.equal(await val("select to_regclass('hd_list.messages')"), null);
  await db.exec(ddl + setupRedemptionFixture);
  // Only synthetic offers. Establish approved availability independently of
  // the 319-322 tests for approval, payment and pickup.
  await db.exec(`alter table hd_inventory.drop_runs disable trigger user;
    update hd_inventory.drop_runs set opens_at=now()-interval '1 day',
    confirmed_version=offer_version,confirmed_by='seller',confirmed_at=now(),confirmation_channel='link',
    approved_version=offer_version,approved_at=now(),approved_by='owner';
    alter table hd_inventory.drop_runs enable trigger user;`);
  area = String(await val("select id from hd_inventory.areas"));
  other = String(
    await val(
      "insert into hd_inventory.areas(slug,name,time_zone) values('west','West','America/Chicago') returning id",
    ),
  );
  seller = String(await val("select id from hd_inventory.restaurants where slug='seller'"));
  runs = (await rows("select id from hd_inventory.drop_runs order by quantity desc,id")).map((r) =>
    String(r.id),
  );
  await atHour(12);
});
after(() => db.close());
async function paid(p: string, used = false, run = runs[0]) {
  const claim = String(
    await val(
      `insert into hd_inventory.claims(run_id,phone,browser_hash,units,name,unit_cents,
    offer_version,hold_expires_at,state,provider_paid_at,test_session_id)
    select id,$2,repeat('a',64),1,name,price_cents,offer_version,now()+interval '10 minutes',$3,now(),
    'cs_test_'||replace(gen_random_uuid()::text,'-','') from hd_inventory.drop_runs where id=$1 returning id`,
      run,
      p,
      used ? "used" : "paid",
    ),
  );
  await rows("insert into hd_inventory.private_passes(claim_id,snapshot) values($1,'{}')", claim);
  if (used)
    await rows(
      "insert into hd_inventory.redemption_records values($1,now(),now(),gen_random_uuid(),false)",
      claim,
    );
  return claim;
}
async function login(p: string) {
  const browser = randomUUID();
  assert.equal(await service.issueCode(p, browser), true);
  const code = String((await messages(p)).at(-1)?.body).slice(-6);
  assert.equal(await service.verifyCode(p, randomUUID(), code), false);
  assert.equal(await service.verifyCode(p, browser, code), true);
  assert.equal(await service.verifyCode(p, browser, code), false);
  return browser;
}

test("[#323 RD-01] P-6 M-5 M-8 M-12 T-43 T-44 unticked checkout, separate YES and both scopes", async () => {
  assert.equal(samplePhone("(214) 555-0101"), phone(1));
  assert.throws(() => samplePhone("+12145552000"));
  const parts = splitDisclosureForLinks();
  assert.equal(parts.pre + "Terms" + parts.between + "Privacy Policy" + parts.post, disclosure);
  for (const [i, flag] of [false, "true", undefined, true].entries()) {
    const p = phone(i),
      c = await paid(p);
    assert.equal(await service.order(p, c, "pass", flag), "sent");
    assert.equal(await service.order(p, c, "pass", true), "duplicate");
    assert.equal((await messages(p)).length, 1);
    assert.equal(String((await messages(p))[0].body).includes(passPrompt), flag === true);
    assert.equal((await entries(p)).length, 0);
    assert.equal(await reply(p, " yes "), flag === true ? "confirmed" : "ignored");
    assert.deepEqual(
      (await entries(p)).map((e) => e.scope),
      flag === true ? ["area", "restaurant"] : [],
    );
    assert.equal(await service.unfollow(p, seller, randomUUID()), "sign-in");
  }
});
test("[#323 RD-01] M-1 M-7 M-9 M-10 M-11 M-18 X-25 X-26 X-27 T-45 T-86 T-87 T-88 scoped permissions and expiry", async () => {
  const p = phone(5);
  assert.throws(() => service.join(p, "next", seller, "true", randomUUID()));
  assert.equal(await service.join(p, "next", seller, true, randomUUID()), "pending");
  assert.equal(await service.join(p, "change", other, true, randomUUID()), "busy");
  assert.equal(await service.notify(p, runs), 0);
  assert.equal((await messages(p))[0].body, prompt);
  assert.equal(await reply(p), "confirmed");
  assert.equal(await service.notify(p, []), 3);
  assert.equal(await service.join(p, "change", other, true, randomUUID()), "pending");
  assert.equal((await entries(p)).length, 1);
  assert.equal(await service.unfollow(p, seller), "sign-in");
  await reply(p);
  assert.equal((await entries(p)).length, 2);
  const browser = await login(p);
  const count = (await messages(p)).length;
  assert.equal(await service.join(p, "about", area, true, randomUUID(), browser), "confirmed");
  assert.equal(await service.unfollow(p, seller, browser), "removed");
  assert.deepEqual(
    (await entries(p)).map((e) => e.scope),
    ["area", "area"],
  );
  assert.equal((await messages(p)).length, count);
  await service.join(p, "heart", seller, true, randomUUID());
  await db.exec("update hd_list.pending set requested_at=now()-interval '7 days'");
  await service.expire();
  assert.equal(await reply(p), "ignored");
  assert.equal((await entries(p)).length, 2);
});
test("[#323 RD-01] M-2 M-3 M-4 M-13 M-14 M-15 M-22 T-46 T-47 T-48 T-49 one run, quiet hours, reopening and rolling cap", async () => {
  const p = phone(6),
    browser = await login(p);
  await service.join(p, "remind", runs[0], true, randomUUID(), browser);
  await atHour(22);
  assert.equal(await service.notify(p, runs), 0);
  await atHour(9);
  assert.equal(await service.notify(p, runs), 1);
  assert.equal(await service.notify(p, runs), 0);
  await service.join(p, "about", area, true, randomUUID(), browser);
  await service.join(p, "heart", seller, true, randomUUID(), browser);
  assert.equal(await service.notify(p, runs), 3);
  assert.equal(await service.notify(p, runs), 0);
  const alerts = (await messages(p)).filter((m) => m.run_id);
  assert.equal(new Set(alerts.map((m) => m.run_id)).size, 4);
  assert.equal(alerts.filter((m) => m.kind === "reminder").length, 1);
  assert.ok(
    alerts.every((m) =>
      String(m.body).match(/^HelloDrop: .*https:\/\/hellodrop.ai\/north\/seller\/.* Reply STOP to opt out$/),
    ),
  );
  await rows(
    "update hd_list.messages set sent_at=now()-interval '168 hours' where customer=(select id from hd_list.customers where phone=$1)",
    p,
  );
  assert.equal(await service.notify(p, runs), 1);
  const q = phone(7);
  await service.join(q, "remind", runs[4], true, randomUUID());
  await reply(q);
  await atHour(21);
  assert.equal(await service.notify(q, runs), 0);
  await db.exec("alter table hd_inventory.drop_runs disable trigger user");
  try {
    await rows("update hd_inventory.drop_runs set closes_at=now()-interval '1 hour' where id=$1", runs[4]);
    await atHour(10);
    assert.equal(await service.notify(q, runs), 0);
    await rows(
      "update hd_inventory.drop_runs set closes_at=now()+interval '1 day',first_sold_out_at=now() where id=$1",
      runs[4],
    );
    assert.equal(await service.notify(q, runs), 0);
    await rows("update hd_inventory.drop_runs set first_sold_out_at=null where id=$1", runs[4]);
  } finally {
    await db.exec("alter table hd_inventory.drop_runs enable trigger user");
  }
});
test("[#323 RD-01] M-16 M-17 M-19 T-50 STOP across scopes, screen and email, replay-safe START", async () => {
  const p = phone(8),
    browser = await login(p);
  await service.join(p, "heart", seller, true, randomUUID(), browser);
  await service.join(p, "remind", runs[0], true, randomUUID(), browser);
  await service.join(p, "about", area, true, randomUUID());
  const event = randomUUID();
  assert.equal(await service.reply(p, event, " stop "), "STOP");
  assert.equal(await service.notify(p, runs), 0);
  const c = await paid(p);
  assert.equal(await service.order(p, c, "pass", true), stoppedCopy);
  assert.equal((await messages(p)).at(-1)?.channel, "email");
  assert.equal(await val("select count(*)::int from hd_inventory.private_passes where claim_id=$1", c), 1);
  assert.equal(await reply(p, "START"), "START");
  assert.equal(await service.reply(p, event, "STOP"), "duplicate");
  assert.equal(await reply(p), "ignored");
  assert.equal((await entries(p)).length, 2);
  assert.equal(await service.notify(p, runs), 4);
});
test("[#323 RD-01] M-20 M-21 T-51 used only, two hour delay, one private incident", async () => {
  const p = phone(9),
    claim = await paid(p, true);
  assert.equal(await service.feedback(p, await paid(p)), false);
  assert.equal(await service.feedback(p, claim), false);
  await rows(
    "update hd_inventory.redemption_records set pickup_at=now()-interval '2 hours' where claim_id=$1",
    claim,
  );
  assert.equal(await service.feedback(phone(10), claim), false);
  assert.equal(await service.feedback(p, claim), true);
  assert.equal(await service.feedback(p, claim), false);
  assert.equal(await reply(p, "3"), "received");
  assert.equal(await reply(p, "3"), "ignored");
  assert.equal(await val("select count(*)::int from hd_list.incidents where claim_id=$1", claim), 1);
  assert.equal((await messages(p)).length, 2);
  assert.deepEqual(await rows("select * from hd_list.feedback_totals"), [
    { restaurant_id: seller, run_id: runs[0], score: 3, responses: 1 },
  ]);
  for (const role of ["anon", "authenticated", "service_role", "test_cashier"])
    assert.equal(await val("select has_schema_privilege($1,'hd_list','usage')", role), false);
});
test("[#323 RD-02] M-5 M-6 M-23 T-43 T-44 T-86 fail closed, separate channels and retries", async () => {
  const p = phone(11),
    claim = await paid(p),
    req = randomUUID();
  assert.throws(() => testDropList(db, { ...env, HELLODROP_ENV: "production" }));
  const noPromo = testDropList(db, { ...env, HELLODROP_ALLOW_MARKETING_SMS: "false" });
  assert.equal(await noPromo.order(p, claim, "pass", true), "sent");
  assert.equal((await messages(p))[0].body, "HelloDrop: Your pass is ready.");
  await assert.rejects(noPromo.join(p, "heart", seller, true, req));
  await assert.rejects(service.join(phone(99), "about", area, true, req));
  const noOrder = testDropList(db, {
    ...env,
    HELLODROP_ALLOW_TRANSACTIONAL_SMS: "false",
    HELLODROP_ALLOW_AUTH_SMS: "false",
  });
  await assert.rejects(noOrder.order(p, await paid(p), "pass", true));
  await assert.rejects(noOrder.issueCode(p, randomUUID()));
  assert.equal(await reply(p), "ignored");
  assert.equal(
    await testDropList(db, { ...env, DROPLIST_ENABLED: "off" }).join(p, "about", area, true, randomUUID()),
    "off",
  );
  await db.exec("alter table hd_list.messages add constraint fail_write check(false) not valid");
  try {
    await assert.rejects(service.join(p, "heart", seller, true, req), /fail_write/);
    assert.equal(await reply(p), "ignored");
    assert.equal((await messages(p)).length, 1);
  } finally {
    await db.exec("alter table hd_list.messages drop constraint fail_write");
  }
  const join = () => noOrder.join(p, "heart", seller, true, req);
  assert.deepEqual(await Promise.all([join(), join()]), ["pending", "duplicate"]);
  assert.equal(await service.join(p, "heart", seller, true, randomUUID()), "pending");
  assert.equal(await reply(p), "confirmed");
  assert.equal(await join(), "duplicate");
  assert.equal((await messages(p)).length, 2);
  const dispatch = () => service.notify(p, runs);
  assert.equal(
    (await Promise.all([dispatch(), dispatch()])).reduce((a, b) => a + b),
    3,
  );
});
test("[#323 RD-02] X-25 X-27 N-8 T-87 code replay, expiry and attempt limit", async () => {
  const p = phone(12),
    browser = randomUUID();
  await service.issueCode(p, browser);
  for (let n = 0; n < 5; n++) assert.equal(await service.verifyCode(p, browser, "invalid"), false);
  assert.equal(await service.verifyCode(p, browser, String((await messages(p))[0].body).slice(-6)), false);
  await db.exec("update hd_list.codes set expires_at=now()-interval '1 second'");
  assert.equal(await service.issueCode(p, browser), true);
  await db.exec("update hd_list.codes set expires_at=now()-interval '1 second'");
  assert.equal(await service.verifyCode(p, browser, String((await messages(p))[1].body).slice(-6)), false);
  assert.equal(await service.unfollow(p, seller, browser), "sign-in");
});
test("[#323 RD-01] M-3 M-13 T-48 five restaurants, followed then purchased then editorial order", async () => {
  await atHour(12);
  const selected: string[] = [],
    shops: string[] = [];
  for (let n = 0; n < 5; n++) {
    const slug = "shop-" + n;
    const cuisine = await val(
      "insert into hd_inventory.cuisines(slug,label) values($1::text,$1::text) returning id",
      slug,
    );
    const shop = String(
      await val(
        `insert into hd_inventory.restaurants(area_id,cuisine_id,slug,name,address,status,terms_accepted_at)
      values($1,$2,$3::text,$3::text,'Synthetic street','active',now()) returning id`,
        other,
        cuisine,
        slug,
      ),
    );
    shops.push(shop);
    const drop = await val(
      "insert into hd_inventory.drops(restaurant_id,slug,dish_key,status) values($1,$2::text,$2::text,'active') returning id",
      shop,
      slug,
    );
    selected.push(
      String(
        await val(
          `insert into hd_inventory.drop_runs(drop_id,run_number,name,description,includes,allergens,price_cents,quantity,
      opens_at,closes_at,use_starts_at,use_ends_at,use_window_text,prep_lead_minutes,video_url,poster_url)
      select $1,1,name,description,includes,allergens,price_cents,quantity,now()+interval '1 hour',closes_at,use_starts_at,
      use_ends_at,use_window_text,prep_lead_minutes,video_url,poster_url from hd_inventory.drop_runs where id=$2 returning id`,
          drop,
          runs[0],
        ),
      ),
    );
  }
  async function approve(open: boolean) {
    await db.exec("alter table hd_inventory.drop_runs disable trigger user");
    try {
      await rows(
        `update hd_inventory.drop_runs set opens_at=now()+make_interval(hours=>$2),
        confirmed_version=offer_version,confirmed_by='seller',confirmed_at=now(),confirmation_channel='link',
        approved_version=offer_version,approved_at=now(),approved_by='owner' where id=any($1::uuid[])`,
        selected,
        open ? -1 : 1,
      );
    } finally {
      await db.exec("alter table hd_inventory.drop_runs enable trigger user");
    }
  }
  const p = phone(14),
    browser = await login(p);
  await service.join(p, "about", other, true, randomUUID(), browser);
  await service.join(p, "heart", shops[4], true, randomUUID(), browser);
  await approve(false);
  assert.equal(await service.notify(p, selected), 0);
  await approve(true);
  await paid(p, false, selected[3]);
  assert.equal(await service.notify(p, selected), 3);
  const ids = (await messages(p)).filter((m) => m.kind === "marketing").map((m) => m.run_id);
  assert.deepEqual(new Set(ids), new Set([selected[4], selected[3], selected[0]]));
  const q = phone(15),
    session = await login(q);
  for (const shop of shops) await service.join(q, "heart", shop, true, randomUUID(), session);
  assert.equal(await service.notify(q, []), 3);
  assert.equal(await service.notify(q, []), 0);
});

test("[#451 RD-02] D-54 T-48 new-Drop copy uses the occasion and dish in the disposable outbox",async()=>{
  // Model a run with the optional field in this in-memory fixture only.
  await db.exec("ALTER TABLE hd_inventory.drop_runs ADD COLUMN occasion text DEFAULT 'Game Day'");
  try{
    await atHour(12);
    const p=phone(39),browser=await login(p);
    await service.join(p,"heart",seller,true,randomUUID(),browser);
    const eligible=await rows("select b.id,b.name from hd_inventory.drop_runs b join hd_inventory.drops d on d.id=b.drop_id where d.restaurant_id=$1",seller);
    await service.notify(p,eligible.map(r=>String(r.id)));
    const sent=(await messages(p)).find(m=>m.kind==="marketing");
    assert.ok(sent);
    const dish=eligible.find(r=>r.id===sent.run_id)!.name;
    assert.ok(String(sent.body).startsWith("HelloDrop: Game Day · "+dish+" is live. "));
  }finally{await db.exec("ALTER TABLE hd_inventory.drop_runs DROP COLUMN occasion");}
});
