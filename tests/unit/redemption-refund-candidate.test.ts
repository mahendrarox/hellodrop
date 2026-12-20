import "./redemption-concurrency";
import {before,after,test} from "node:test";
import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import {readFileSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {setTimeout as sleep} from "node:timers/promises";
import {PGlite} from "@electric-sql/pglite";
import {setupRedemptionFixture} from "./redemption-refund-fixture";
import {cashierCode,cashierCandidate,refundAdminCandidate,refundWorkerCandidate,simulatedRefundProvider,simulateNextRefund} from "../../lib/commerce/redemption-refund-candidate";
import type {HeldClaim} from "../../lib/commerce/test-checkout-candidate";
import {paymentCandidate} from "../../lib/commerce/payment-pass-candidate";
const dir=mkdtempSync(join(tmpdir(),"hd-321-"));
let db=new PGlite({dataDir:dir,database:"template1"});
const q=(sql:string,params?:unknown[])=>db.query<Record<string,unknown>>(sql,params);
const value=async(sql:string,params?:unknown[])=>(await q(sql,params)).rows[0]?.value;
const cstore=cashierCandidate({query:q}),admin=refundAdminCandidate({query:q}),worker=refundWorkerCandidate({query:q}),payments=paymentCandidate({query:q});
const browser=(n:number)=>createHash("sha256").update("test-browser-"+n).digest("hex");
const phone=(n:number)=>"+1202555"+String(100+n).padStart(4,"0");
let family:string,batch:string,pickup:string,closure:string,noshow:string,restaurant:string;
type Paid={hold:HeldClaim;token:string;code:string;session:string};
const reserve=async(run:string,n:number,units=1)=>(await value("select hd_inventory.reserve_test_hold($1,$2,$3,$4,$5) value",[run,phone(n),browser(n),randomUUID(),units])) as HeldClaim;
async function settle(c:HeldClaim,id:string){
  const e={id:"evt_"+id,livemode:false as const,kind:"paid" as const,claimId:c.id,sessionId:"cs_test_"+id,intentId:"pi_"+id,amountCents:c.unitCents*c.units,currency:"usd",completedAt:new Date(Math.floor(Date.now()/1000)*1000).toISOString()};
  return payments.process(await payments.enqueue(e));
}
async function pay(run:string,n:number,units=1):Promise<Paid>{
  const h=await reserve(run,n,units);assert.equal(await settle(h,"p"+n),"fulfilled");
  const p=(await q("select token,text_code from hd_inventory.private_passes where claim_id=$1",[h.id])).rows[0];
  return {hold:h,token:String(p.token),code:String(p.text_code),session:"cs_test_p"+n};
}
async function login(role:string,fn:()=>Promise<void>){await db.close();db=new PGlite({dataDir:dir,database:"template1",username:role});try{await fn()}finally{await db.close();db=new PGlite({dataDir:dir,database:"template1"})}}
async function timing(run:string,close:string,start:string,end:string,open:string="now()-interval '3 days'"){
  // Synthetic clocks only. Do not edit an approved hosted offer.
  await db.exec("alter table hd_inventory.drop_runs disable trigger user");
  try{await q("update hd_inventory.drop_runs set opens_at="+open+",closes_at="+close+",use_starts_at="+start+",use_ends_at="+end+" where id=$1",[run]);}
  finally{await db.exec("alter table hd_inventory.drop_runs enable trigger user");}
}
const counts=async(run:string)=>(await q("select paid_units,held_units from hd_inventory.drop_runs where id=$1",[run])).rows[0];
const state=async(id:string)=>value("select state value from hd_inventory.claims where id=$1",[id]);
before(async()=>{
  const ddl=["001_inventory.sql","002_reservations.sql","003_payment_passes.sql","004_redemption_refunds.sql"].map(f=>readFileSync("db/candidates/"+f,"utf8")).join("\n");
  await db.exec("create role anon;create role authenticated;create role service_role bypassrls;"+ddl+setupRedemptionFixture);
  const rows=(await q("select r.id,r.offer_version,d.slug from hd_inventory.drop_runs r join hd_inventory.drops d on d.id=r.drop_id order by d.slug")).rows;
  const find=(s:string)=>String(rows.find(r=>r.slug===s)?.id);
  family=find("family-tray");batch=find("second-tray");pickup=find("pickup-tray");closure=find("closure-tray");noshow=find("noshow-tray");
  restaurant=String(await value("select id value from hd_inventory.restaurants where slug='seller'"));
  for(const [role,action] of [["test_restaurant","confirm"],["test_founder","authorize"]])await login(role,async()=>{for(const r of rows)await q("select hd_inventory."+action+"_offer($1,$2)",[r.id,r.offer_version]);});
  await sleep(Math.max(0,Number(await value("select extract(epoch from max(opens_at)-clock_timestamp())*1000 value from hd_inventory.drop_runs")))+100);
  await q("update hd_inventory.checkout_control set test_enabled=true,paused=false");
});
after(async()=>{try{await db.close()}finally{rmSync(dir,{recursive:true,force:true})}});
let sold:Paid,otherSale:Paid,firstUsed:Paid,offline:Paid,offlineRefund:Paid,offlineUsed:Paid,noShow:Paid,closureSale:Paid;
const provider=simulatedRefundProvider();
test("[#321 RD-03] C-21 C-23 T-30 T-31 full refund releases before cutoff, first sold-out preserved, retry/failure and crash",async()=>{
  sold=await pay(family,1,4);otherSale=await pay(family,2);
  const first=await value("select first_sold_out_at value from hd_inventory.drop_runs where id=$1",[family]);assert.ok(first);
  assert.deepEqual(await counts(family),{paid_units:5,held_units:0});
  await assert.rejects(reserve(family,3),/No free units/);
  await login("test_cashier",async()=>{
    assert.equal(await cstore.cantFulfil(sold.code,"ran_out"),"refund_pending");
    assert.equal(await cstore.cantFulfil(sold.code,"ran_out"),"refund_pending");
    assert.equal((await cstore.redeem(sold.code)).status,"refund_pending");
  });
  assert.deepEqual(await counts(family),{paid_units:1,held_units:0});
  assert.equal((await payments.pass(sold.token) as Record<string,unknown>).available,false);
  assert.equal(await value("select result value from hd_inventory.pass_delivery_jobs where claim_id=$1",[sold.hold.id]),"failed");
  const replacement=await pay(family,3,4);
  assert.ok(replacement.token);assert.deepEqual(await counts(family),{paid_units:5,held_units:0});
  assert.equal(String(await value("select first_sold_out_at value from hd_inventory.drop_runs where id=$1",[family])),String(first));
  const lease=await worker.lease();assert.ok(lease);assert.equal(lease.amountCents,10000);
  const receipt=provider.create(lease,"failed");
  await assert.rejects(worker.finish(lease,{...receipt,amountCents:1}),/does not match full/);
  assert.equal(await worker.finish(lease,receipt),true);
  assert.equal(await state(sold.hold.id),"refund_pending");
  assert.equal(await worker.lease(),null);
  assert.equal(await value("select count(*)::int value from hd_inventory.payment_incidents where incident_key like 'refund-failed:%'"),1);
  await q("update hd_inventory.test_refund_obligations set next_at=now() where session_id=$1",[sold.session]);
  const retry=await worker.lease();assert.ok(retry);assert.notEqual(retry.key,lease.key);
  const successful=provider.create(retry,"succeeded");
  // Simulate process dying after provider accepted full refund and before commit.
  await q("update hd_inventory.test_refund_obligations set lease_until=now()-interval '1 second' where session_id=$1",[sold.session]);
  const recovered=await worker.lease();assert.ok(recovered);assert.equal(recovered.key,retry.key);
  assert.deepEqual(provider.create(recovered,"succeeded"),successful);
  assert.equal(await worker.finish(retry,successful),false);
  assert.equal(await worker.finish(recovered,successful),true);
  assert.equal(await worker.finish(recovered,successful),false);
  assert.equal(await state(sold.hold.id),"refunded");
  assert.equal(await value("select payer value from hd_inventory.refund_financial_effects where session_id=$1",[sold.session]),"restaurant");
  assert.equal(provider.attempts,2);
  // Prepare the next independent slices while restaurant is still active.
  firstUsed=await pay(pickup,4,2);offline=await pay(pickup,5);offlineRefund=await pay(pickup,6);offlineUsed=await pay(pickup,7);
  noShow=await pay(noshow,8);closureSale=await pay(closure,9);
});
test("[#321 RD-01] X-7 X-8 X-9 X-10 X-19–X-23 T-33 T-83 scoped scan, rate limit, pickup list and offline conflicts",async()=>{
  assert.equal(cashierCode("https://hellodrop.example/pass/"+firstUsed.token,"https://hellodrop.example"),firstUsed.token);
  assert.equal(cashierCode(firstUsed.code.toLowerCase(),"https://hellodrop.example"),firstUsed.code);
  assert.throws(()=>cashierCode("https://evil.example/pass/"+firstUsed.token,"https://hellodrop.example"),/Invalid/);
  await login("test_outside_cashier",async()=>{
    assert.equal((await cstore.redeem(firstUsed.code)).status,"not_found");
    for(let i=0;i<4;i++)assert.equal((await cstore.redeem("AAAAAAAAAAAA")).status,"not_found");
    assert.equal((await cstore.redeem(firstUsed.code)).status,"rate_limited");
    await assert.rejects(q("select * from hd_inventory.claims"),/permission denied/);
  });
  await login("test_cashier",async()=>{
    assert.equal((await cstore.redeem(firstUsed.code)).status,"outside_window");
    await assert.rejects(admin.cancel(pickup),/permission denied/);
    await assert.rejects(cstore.pickupList(pickup),/not available/);
  });
  await timing(pickup,"now()-interval '2 hours'","now()+interval '1 hour'","now()+interval '2 hours'");
  assert.equal(await payments.finalCount(pickup),true);
  let list:string;
  await login("test_cashier",async()=>{
    const r=await cstore.pickupList(pickup) as {listId:string;items:Record<string,unknown>[]};
    list=r.listId;assert.equal(r.items.length,4);assert.deepEqual(Object.keys(r.items[0]).sort(),["code","units"]);
  });
  await timing(pickup,"now()-interval '2 hours'","now()-interval '1 minute'","now()+interval '20 minutes'");
  await login("test_cashier",async()=>{
    const result=await cstore.redeem(firstUsed.token);assert.equal(result.status,"used");assert.equal(result.units,2);
    const duplicate=await cstore.redeem(firstUsed.token);assert.equal(duplicate.status,"already_used");assert.equal(duplicate.usedAt,result.usedAt);
    assert.equal((await cstore.redeem(offlineUsed.code)).status,"used");
  });
  // Admin initiates a legitimate full refund after cutoff; list still shows
  // original code but online status marks it invalid. No capacity reopens.
  await login("test_refund_admin",async()=>{
    assert.equal(await admin.refund(offlineRefund.hold.id,null,true),true);
  });
  const handoff=new Date().toISOString();
  await sleep(150);
  await timing(pickup,"now()-interval '2 hours'","now()-interval '1 hour'","now()-interval '10 milliseconds'");
  await login("test_cashier",async()=>{
    const items=await cstore.pickupListStatus(list!) as {code:string;valid:boolean}[];
    assert.equal(items.find(i=>i.code===offlineRefund.code)?.valid,false);
    assert.equal((await cstore.redeem(offline.code)).status,"outside_window");
    assert.equal((await cstore.redeem(offline.code,list!,handoff)).status,"used");
    assert.equal((await cstore.redeem(offlineRefund.code,list!,handoff)).status,"refund_pending");
    assert.equal((await cstore.redeem(offlineUsed.code,list!,handoff)).status,"already_used");
    assert.equal((await cstore.redeem(firstUsed.code,list!,new Date(Date.now()+60000).toISOString())).status,"invalid_offline");
  });
  assert.equal(await value("select count(*)::int value from hd_inventory.fulfilment_incidents where reason='offline_conflict'"),2);
  assert.equal(await value("select offline value from hd_inventory.redemption_records where claim_id=$1",[offline.hold.id]),true);
  assert.deepEqual(await counts(pickup),{paid_units:5,held_units:0});
  await timing(pickup,"now()-interval '28 hours'","now()-interval '27 hours'","now()-interval '25 hours'");
  await login("test_cashier",async()=>{assert.equal((await cstore.redeem(offline.code,list!,handoff)).status,"invalid_offline");});
  assert.equal(await simulateNextRefund(worker,provider,"succeeded"),true);
  assert.equal(await state(offlineRefund.hold.id),"refunded");
});
test("[#321 RD-02] C-16 T-27 T-31 fifty checkout reservations cancellation, late payments and expiry, no duplicate refund",async()=>{
  const holds=await Promise.all(Array.from({length:50},(_,i)=>reserve(batch,100+i)));
  for(let i=0;i<10;i++)assert.equal(await settle(holds[i],"batch"+i),"fulfilled");
  for(let i=10;i<50;i++)await q("select hd_inventory.attach_test_session($1,$2,null)",[holds[i].id,"cs_test_batch"+i]);
  await login("test_refund_admin",async()=>{assert.equal(await admin.cancel(batch),true);assert.equal(await admin.cancel(batch),true);});
  await assert.rejects(reserve(batch,200),/not available/i);
  assert.deepEqual(await counts(batch),{paid_units:0,held_units:40});
  assert.equal(await value("select count(*)::int value from hd_inventory.test_recovery_candidates()"),40);
  for(let i=10;i<30;i++)assert.equal(await settle(holds[i],"batch"+i),"refund_pending");
  for(let i=30;i<50;i++){assert.equal(await value("select hd_inventory.release_expired_test_session($1,$2) value",[holds[i].id,"cs_test_batch"+i]),true);}
  assert.deepEqual(await counts(batch),{paid_units:0,held_units:0});
  const passRows=(await q("select p.token,p.text_code,c.id from hd_inventory.private_passes p join hd_inventory.claims c on c.id=p.claim_id where c.run_id=$1",[batch])).rows;
  assert.equal(passRows.length,10);
  await login("test_cashier",async()=>{assert.equal((await cstore.redeem(String(passRows[0].text_code))).status,"refund_pending");});
  for(let i=0;i<30;i++)assert.equal(await simulateNextRefund(worker,provider,"succeeded"),true);
  assert.equal(await value("select count(*)::int value from hd_inventory.test_payments where session_id like 'cs_test_batch%'"),30);
  assert.equal(await value("select count(*)::int value from hd_inventory.test_refund_obligations where session_id like 'cs_test_batch%' and status='refunded'"),30);
  assert.equal(await value("select count(*)::int value from hd_inventory.test_refund_attempts where session_id like 'cs_test_batch%'"),30);
  assert.equal(await value("select count(*)::int value from hd_inventory.claims where run_id=$1 and state='refunded'",[batch]),30);
  assert.equal(await value("select count(*)::int value from hd_inventory.claims where run_id=$1 and state='expired'",[batch]),20);
  // Redelivered *new* event ID cannot reissue a pass or create a refund.
  const existing=(await q("select evidence from hd_inventory.payment_inbox where event_id='evt_batch10'")).rows[0].evidence as Parameters<typeof payments.enqueue>[0];
  await payments.process(await payments.enqueue({...existing,id:"evt_batch10retry"}));
  assert.equal(await value("select count(*)::int value from hd_inventory.test_refund_obligations where session_id like 'cs_test_batch%'"),30);
});
test("[#321 RD-03] X-14–X-18 C-30 C-31 R-21 T-36 T-37 T-77 T-79 used refund admin incident, pause, closure and goodwill compensation",async()=>{
  await q("insert into hd_inventory.test_settled_claims values($1,4250),($2,2125)",[firstUsed.hold.id,noShow.hold.id]);
  await login("test_cashier",async()=>{
    assert.equal(await cstore.cantFulfil(firstUsed.code,"wrong_item"),"admin_required");
    assert.equal(await cstore.cantFulfil(firstUsed.code,"wrong_item"),"admin_required");
  });
  assert.equal(await state(firstUsed.hold.id),"used");
  assert.equal(await value("select status value from hd_inventory.restaurants where id=$1",[restaurant]),"paused");
  await assert.rejects(reserve(family,201),/not available/i);
  await login("test_refund_admin",async()=>{
    assert.equal(await admin.refund(firstUsed.hold.id,null,false),false);
    assert.equal(await admin.refund(firstUsed.hold.id,"failure:"+firstUsed.hold.id,false),true);
    const matches=await admin.find(firstUsed.code) as Record<string,unknown>[];assert.equal(matches[0].state,"refund_pending");
    const cases=await admin.incidents("open") as Record<string,unknown>[];assert.ok(cases.some(i=>i.incident_key==="failure:"+firstUsed.hold.id&&i.owner_id));
    assert.equal(await admin.resolve("failure:"+firstUsed.hold.id,"Refund requested; wrong item"),true);
  });
  assert.equal(await simulateNextRefund(worker,provider,"succeeded"),true);
  assert.equal(await value("select next_settlement_adjustment_cents value from hd_inventory.refund_financial_effects where session_id=$1",[firstUsed.session]),4250);
  assert.deepEqual(await counts(pickup),{paid_units:5,held_units:0});
  // Unused pass after pickup/out-of-offline grace stays sold, no automatic refund.
  await timing(noshow,"now()-interval '28 hours'","now()-interval '27 hours'","now()-interval '25 hours'");
  assert.equal(await worker.expireNoShows(noshow),1);
  assert.equal(await worker.expireNoShows(noshow),0);
  assert.equal(await state(noShow.hold.id),"expired");
  await login("test_cashier",async()=>{assert.equal((await cstore.redeem(noShow.code)).status,"expired");});
  assert.deepEqual(await counts(noshow),{paid_units:1,held_units:0});
  assert.equal(await value("select count(*)::int value from hd_inventory.test_refund_obligations where session_id=$1",[noShow.session]),0);
  await login("test_refund_admin",async()=>{assert.equal(await admin.refund(noShow.hold.id,null,true),true);});
  assert.equal(await simulateNextRefund(worker,provider,"succeeded"),true);
  assert.equal(await value("select next_settlement_adjustment_cents value from hd_inventory.refund_financial_effects where session_id=$1",[noShow.session]),0);
  assert.equal(await value("select payer value from hd_inventory.refund_financial_effects where session_id=$1",[noShow.session]),"hellodrop");
  // Unexpected closure cancels the restaurant's current runs, but never another seller.
  await login("test_refund_admin",async()=>{const request=randomUUID();assert.equal(await admin.closeRestaurant(restaurant,request),true);assert.equal(await admin.closeRestaurant(restaurant,request),false);assert.equal(await admin.closeRestaurant(restaurant,randomUUID()),false);});
  assert.equal(await state(closureSale.hold.id),"refund_pending");
  assert.equal(await value("select count(*)::int value from hd_inventory.fulfilment_incidents where reason='closed'"),1);
  // Pending provider response is polled by reference, not a second create.
  await q("update hd_inventory.test_refund_obligations set next_at=now()+interval '1 day' where status='pending' and session_id<>$1",[closureSale.session]);
  assert.equal(await simulateNextRefund(worker,provider,"pending"),true);
  assert.equal(await state(closureSale.hold.id),"refund_pending");
  const ref=String(await value("select provider_ref value from hd_inventory.test_refund_attempts where session_id=$1",[closureSale.session]));
  const attempts=provider.attempts;provider.resolve(ref,"succeeded");
  await q("update hd_inventory.test_refund_obligations set next_at=now() where session_id=$1",[closureSale.session]);
  assert.equal(await simulateNextRefund(worker,provider,"succeeded"),true);
  assert.equal(provider.attempts,attempts);
  assert.equal(await state(closureSale.hold.id),"refunded");

  await login("service_role",async()=>{await assert.rejects(q("select * from hd_inventory.test_refund_obligations"),/permission denied/);await assert.rejects(q("select hd_inventory.cancel_test_run($1)",[batch]),/permission denied/);});
});
