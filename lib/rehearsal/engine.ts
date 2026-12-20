// Local browser Postgres only. No hosted connection string or transport.
// A transaction spans each action and its view. An interrupted action cannot
// advance the screen ahead of the underlying order.
import type { PGlite, Transaction } from "@electric-sql/pglite";
import type { FoodOffer } from "./offers";
import { queries, hashBrowser } from "../creators/candidate";
import { localServices, staff } from "./services";
export { localServices } from "./services";
import { simulateInRun } from "./demand";
import type { TestPaymentRow } from "../commerce/settlement-candidate";
import { sqlCheckoutCandidate } from "../commerce/sql-checkout-store-candidate";
import {
  cashierCandidate,
  cashierCode,
  refundWorkerCandidate,
  simulatedRefundProvider,
  simulateNextRefund,
} from "../commerce/redemption-refund-candidate";
import { testOperations } from "../commerce/settlement-candidate";

const author = "36400000-0000-4000-8000-000000000002";
// The legacy single-dish demo retains its own store. Each feed run uses
// the remaining sample batch, never synthetic "paid" claims for other buyers.
export type Selection = FoodOffer & { deadline: number };
async function seedMenu(db: Transaction, o?: Selection) {
  await db.query("insert into hd_inventory.areas(slug,name,time_zone) values($1,$2,'America/Chicago')", [
    o?.areaSlug ?? "prosper",
    o?.area ?? "Prosper",
  ]);
  await db.query("insert into hd_inventory.cuisines(slug,label) values($1,$2)", [
    o?.cuisine ?? "indian",
    o?.cuisine ?? "Indian",
  ]);
  await db.query(
    `insert into hd_inventory.restaurants(area_id,cuisine_id,slug,name,address,status,terms_accepted_at)
    select a.id,c.id,$1,$2,$3,'active',now() from hd_inventory.areas a cross join hd_inventory.cuisines c`,
    [
      o?.restaurantSlug ?? "spice-table",
      o?.restaurant ?? "Spice Table",
      "Sample pickup counter, " + (o?.area ?? "Prosper"),
    ],
  );
  await db.query(
    "insert into hd_inventory.drops(restaurant_id,slug,dish_key,status) select id,$1,$2,'active' from hd_inventory.restaurants",
    [o?.slug ?? "family-biryani", o?.id ?? "biryani"],
  );
  await db.query("insert into hd_creator.markets select id,$1 from hd_inventory.areas", [o?.metro ?? "DFW"]);
}
const fixture = `
 create table rehearsal(run uuid primary key,seq int unique,browser uuid,phone text,claim uuid,request uuid,join_list boolean default false);
 insert into hd_inventory.cashier_principals(login_oid,login_name,principal_id,role,restaurant_id,valid_until)
 select oid,rolname,'${staff}','cashier',(select id from hd_inventory.restaurants),'infinity'::timestamptz from pg_roles where rolname=session_user;
 update hd_inventory.checkout_control set test_enabled=true,paused=false;

 insert into hd_creator.staff values('${staff}','founder');
 update hd_creator.control set enabled=true;
 insert into hd_list.customers(phone,verified_at) values('+12145550199',now());
 insert into hd_list.sessions select '${author}',id,now(),now()+interval '365 days' from hd_list.customers;
`;
// Fixture-only time compression. Advance an invented run into pickup before
// scan. Never change a deployed clock, provider or actual restaurant record.
async function fixtureWindow(db: Transaction, sql: string, args: unknown[] = []) {
  await db.exec("alter table hd_inventory.drop_runs disable trigger user");
  await db.query(sql, args);
  await db.exec("alter table hd_inventory.drop_runs enable trigger user");
}
async function start(db: Transaction, returning = false, offer?: Selection, standaloneDemand = false) {
  const dish = offer?.run;
  const creatorPath = "/@marco/" + (offer?.slug ?? "family-biryani");
  const q = queries(db);
  const last = await q.one("select * from rehearsal order by seq desc limit 1");
  const seq = Number(last?.seq ?? 0) + 1;
  const phone = returning && last ? String(last.phone) : "+121455501" + String(seq).padStart(2, "0");
  if (seq > 98) throw new Error("Sample limit reached");
  const { creator, admin } = localServices(db, phone),
    browser = crypto.randomUUID();
  if (!last) {
    const a = await q.must("select id from hd_inventory.areas");
    const id = await creator.signup(author, "marco", "Marco", "marco", String(a.id), true);
    await admin.approve(id, [offer?.metro ?? "DFW"], "Pilot 1");
  } else {
    await fixtureWindow(
      db,
      // Close the prior fixture without moving the start of its demand timeline.
      "update hd_inventory.drop_runs set closes_at=least(closes_at,now()) where id=$1",
      [last.run],
    );
  }
  await db.query("insert into hd_list.customers(phone,verified_at) values($1,now()) on conflict do nothing", [
    phone,
  ]);
  // A pre-verified sample identity. No authentication endpoint or SMS.
  await db.query(
    "insert into hd_list.sessions select $1,id,now(),now()+interval '1 day' from hd_list.customers where phone=$2",
    [browser, phone],
  );
  await fixtureWindow(
    db,
    `insert into hd_inventory.drop_runs(drop_id,run_number,name,description,includes,allergens,price_cents,
   quantity,max_units_per_phone,opens_at,closes_at,use_starts_at,use_ends_at,use_window_text,prep_lead_minutes,poster_url,
   offer_version,confirmed_version,confirmed_by,confirmed_at,confirmation_channel,approved_version,approved_by,approved_at)
   select id,$1,$3,$4,$5::text[],$6::text[],$7,$8,coalesce($13::int,hd_inventory.max_units_per_phone()),
   now()-make_interval(secs=>$12),$9::timestamptz,$9::timestamptz+interval '1 hour',$9::timestamptz+interval '2 hours',
   $10,30,$11,$2,$2,'sample restaurant',now(),'link',$2,'sample owner',now()
   from hd_inventory.drops`,
    [
      seq,
      crypto.randomUUID(),
      dish?.name ?? "Family Biryani",
      dish?.description ?? "Chicken biryani with raita",
      dish?.includes ?? ["1 tray"],
      dish?.allergens ?? ["milk"],
      dish?.price_cents ?? 2500,
      offer?.stock ?? 25,
      new Date(offer?.deadline ?? Date.now() + 86400000).toISOString(),
      dish?.use_window_text ?? "Sample pickup",
      dish?.poster_url ?? "/p1a-fixtures/biryani.webp",
      standaloneDemand ? 585 : offer ? 550 : 3600,
      dish?.max_units_per_phone ?? null,
    ],
  );
  const run = String((await q.must("select id from hd_inventory.drop_runs where run_number=$1", seq)).id);
  await admin.publishTerms(run, offer ? "PICKUP" : "BIRYANI", 103, "Sample run " + seq, false);
  await creator.tag(author, run);
  const ticket = await creator.qualify(browser, creatorPath, "external");
  const visit = await creator.open(browser, creatorPath, ticket, "staging", "sample");
  if (!visit.visit) throw new Error("Sample link unavailable");
  await db.query("insert into rehearsal(run,seq,browser,phone,request) values($1,$2,$3,$4,$5)", [
    run,
    seq,
    browser,
    phone,
    crypto.randomUUID(),
  ]);
}
export async function initialize(db: PGlite, schema: string, sample?: Selection | true) {
  const offer = sample === true ? undefined : sample;
  await db.transaction(async (c) => {
    if ((await queries(c).must("select to_regclass('public.rehearsal') as present")).present) return;
    await c.exec("create role anon;create role authenticated;create role service_role;" + schema);
    await seedMenu(c, offer);
    await c.exec(fixture);
    await start(c, false, offer, sample === true);
  });
}
type Row = {
  run: string;
  seq: number;
  browser: string;
  phone: string;
  request: string;
  claim: string | null;
  join_list: boolean;
  state: "held" | "paid" | "used" | "refunded" | null;
  units: number;
  token: string | null;
  code: string | null;
  price: number;
  fee: number;
  earning: "pending" | "payable" | "void" | "held" | null;
  available: number;
  confirmed: boolean;
  expires: Date | null;
  handle: string;
  first_sale: boolean;
  redeemed: number;
};
async function read(db: Transaction) {
  const row = await queries(db)
    .must(`select t.*,c.state,c.units,c.hold_expires_at expires,p.token,p.text_code code,
 b.price_cents price,b.quantity-b.paid_units-b.held_units available,e.cents fee,e.state earning,e.first_sale,
 a.handle,exists(select from hd_list.entries x join hd_list.customers u on u.id=x.customer where u.phone=t.phone) confirmed,
 (select count(*)::int from hd_inventory.redemption_records where claim_id=t.claim) redeemed
 from rehearsal t join hd_inventory.drop_runs b on b.id=t.run
 join hd_creator.visits v on v.browser_hash=encode(sha256(convert_to(t.browser::text,'UTF8')),'hex')
 join hd_creator.accounts a on a.id=v.creator left join hd_inventory.claims c on c.id=t.claim
 left join hd_inventory.private_passes p on p.claim_id=c.id left join hd_creator.earnings e on e.claim=c.id
 order by t.seq desc limit 1`);
  return row as Row;
}
export type Snapshot = Omit<Row, "phone" | "request" | "browser"> & { restaurant: number; gross: number };
function project(row: Row): Snapshot {
  const { phone, request, browser, ...summary } = row;
  const gross = row.state && !["held", "refunded"].includes(row.state) ? row.units * row.price : 0;
  return { ...summary, gross, restaurant: gross - Math.round((gross * 15) / 100) };
}
export type Action =
  | { type: "load" | "pay" | "yes" | "refund" | "reconcile" | "restart" | "repeat" | "cancel" }
  | { type: "prime" | "interest" | "confirmInterest" | "resell" }
  | { type: "reserve"; units: number; consent: boolean }
  | { type: "redeem"; code: string };
export async function advance(db: PGlite, action: Action, expectedRun?: string, offer?: Selection) {
  return db.transaction(async (c) => {
    const row = await read(c),
      q = queries(c),
      store = sqlCheckoutCandidate(c, c);
    const { run, claim, phone, request, browser } = row;
    if (
      offer &&
      (row.price !== offer.run.price_cents ||
        !(await q.one(
          "select 1 from hd_inventory.drop_runs b join hd_inventory.drops d on d.id=b.drop_id where b.id=$1 and d.dish_key=$2 and b.name=$3 and b.quantity=$4",
          run,
          offer.id,
          offer.run.name,
          offer.stock,
        )))
    )
      throw new Error("Different saved offer");
    if (expectedRun && expectedRun !== run) throw new Error("Stale rehearsal");
    const { list, admin } = localServices(c, phone);
    let status = "";
    switch (action.type) {
      case "load":
        break;
      case "prime":
      case "resell": {
        if (!offer || Date.now() >= offer.deadline) throw new Error("Drop closed");
        const { report } = await simulateInRun(c, "load");
        const initial = !row.state && report.units === 0 && row.available > 1;
        const reopened = row.state === "refunded" && row.available === 1 && report.seconds !== null;
        if (action.type === "prime" ? !initial : !reopened) throw new Error("Unavailable batch");
        await simulateInRun(c, "fill");
        break;
      }
      case "interest":
      case "confirmInterest": {
        if (!offer || !(await simulateInRun(c, "load")).report.shareable)
          throw new Error("No sold-out batch");
        await simulateInRun(c, action.type === "interest" ? "request" : "yes");
        break;
      }
      case "reserve": {
        if (row.state) throw new Error("Already reserved");
        if (offer && Date.now() >= offer.deadline) throw new Error("Drop closed");
        const h = await store.reserve({
          runId: run,
          phone,
          browserHash: await hashBrowser(browser),
          requestId: request,
          units: action.units,
        });
        if (!h.referral) throw new Error("Referral expired");
        await store.attach(h.id, "cs_test_" + h.id.replaceAll("-", ""), null);
        await c.query("update rehearsal set claim=$1,join_list=$2 where run=$3", [
          h.id,
          action.consent === true,
          run,
        ]);
        break;
      }
      case "cancel": {
        if (!claim || row.state !== "held") throw new Error("No hold");
        await store.releaseExpired(claim, "cs_test_" + claim.replaceAll("-", ""));
        await c.query(
          "update rehearsal set claim=null,request=gen_random_uuid(),join_list=false where run=$1",
          [run],
        );
        break;
      }
      case "pay": {
        if (!claim || row.state !== "held") throw new Error("No hold");
        if (
          !(await q.one(
            "select 1 from hd_inventory.claims where id=$1 and hold_expires_at>clock_timestamp()+interval '1 second'",
            claim,
          ))
        )
          throw new Error("Hold expired");
        const k = claim.replaceAll("-", "");
        const event = {
          id: "evt_" + k,
          kind: "paid",
          livemode: false,
          claimId: claim,
          sessionId: "cs_test_" + k,
          intentId: "pi_" + k,
          currency: "usd",
          amountCents: row.units * row.price,
          completedAt: (await q.must("select clock_timestamp() as ts")).ts,
        };
        const { result } = await q.must(
          "select hd_inventory.process_test_payment(hd_inventory.enqueue_test_payment($1::jsonb)) result",
          JSON.stringify(event),
        );
        if (result !== "fulfilled") throw new Error("Payment refused");
        await list.order(phone, claim, "pass", row.join_list);
        if (!offer)
          await fixtureWindow(
            c,
            `update hd_inventory.drop_runs set opens_at=now()-interval '2 hours',closes_at=now()-interval '1 hour',
         use_starts_at=now()-interval '15 minutes',use_ends_at=now()+interval '24 hours' where id=$1`,
            [run],
          );
        break;
      }
      case "yes": {
        if (!row.join_list || !claim || (await list.reply(phone, crypto.randomUUID(), "YES")) !== "confirmed")
          throw new Error("No pending consent");
        break;
      }
      case "redeem": {
        if (!claim || !row.token) throw new Error("No pass");
        const code = action.code.trim();
        if (code !== row.token && code.toUpperCase() !== row.code) {
          status = "not_found";
          break;
        }
        // Compress the pickup window only for this test scan. Restore the original
        // timestamps (including microseconds) before reading any demand summary.
        if (offer) {
          await c.query(
            "create temporary table scan_window on commit drop as select id,opens_at,closes_at,use_starts_at,use_ends_at from hd_inventory.drop_runs where id=$1",
            [run],
          );
          await fixtureWindow(
            c,
            `update hd_inventory.drop_runs set opens_at=now()-interval '2 hours',closes_at=now()-interval '1 hour',
              use_starts_at=now()-interval '15 minutes',use_ends_at=now()+interval '24 hours' where id=$1`,
            [run],
          );
        }
        const result = await cashierCandidate(c).redeem(cashierCode(code, "https://example.invalid"));
        if (offer)
          await fixtureWindow(
            c,
            `update hd_inventory.drop_runs r set opens_at=w.opens_at,closes_at=w.closes_at,
          use_starts_at=w.use_starts_at,use_ends_at=w.use_ends_at from scan_window w where r.id=w.id`,
          );
        status = result.status;
        break;
      }
      case "refund": {
        if (!row.token || row.state !== "paid") throw new Error("Cannot refund");
        const state = await cashierCandidate(c).cantFulfil(row.token, "ran_out");
        if (
          state !== "refund_pending" ||
          !(await simulateNextRefund(refundWorkerCandidate(c), simulatedRefundProvider(), "succeeded"))
        )
          throw new Error("Refund incomplete");
        break;
      }
      case "reconcile": {
        if (!claim || row.state !== "used") throw new Error("Pickup required");
        // Build the complete synthetic provider export from original event
        // evidence, independently of the payment rows it must reconcile.
        const payments = await c.query<TestPaymentRow>(
          `
          select distinct e->>'sessionId' session,e->>'intentId' intent,e->>'currency' currency,
            (e->>'amountCents')::int amount,0 refunded,0 chargeback,103 processing
          from hd_inventory.payment_inbox i cross join lateral (select i.evidence e) src
          join hd_inventory.claims c on c.id=(e->>'claimId')::uuid
          where c.run_id=$1 and i.result='fulfilled' and e->>'kind'='paid'`,
          [run],
        );
        const matched = await testOperations(c, c).importSnapshot({
          run,
          complete: true,
          livemode: false,
          payments: payments.rows,
        });
        // Commit the mismatch marker so a reload cannot bring the card back.
        if (!matched) {
          status = "mismatch";
          break;
        }
        await admin.refresh();
        break;
      }
      case "restart":
      case "repeat": {
        if (row.state === "held" || row.state === "paid") throw new Error("Finish the order first");
        await start(c, action.type === "repeat", offer);
        break;
      }
    }
    const snapshot = project(await read(c));
    const demand = offer ? await simulateInRun(c, "load") : undefined;
    return { snapshot, status, demand };
  });
}
