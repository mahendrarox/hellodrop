import {test,before,after} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {PGlite} from "@electric-sql/pglite";
import {fixture,origin} from "../fixtures/cashier";
import {cashier,extractToken,processRefund,type TestRefundProvider} from "../../lib/commerce/cashier";
import {createPassStore,passUrl} from "../../lib/commerce/private-pass";
import {createCheckoutService} from "../../lib/commerce/checkout-service";
import type {TestStripe} from "../../lib/commerce/stripe-test";

const native=process.env.HD321_NATIVE_TEST==="1";
// Only the disposable loopback cluster created by the native test launcher.
const pool=native?new (require("pg").Pool)({host:"127.0.0.1",port:54921,user:"hd321",password:process.env.HD321_DB_PASSWORD,database:"postgres",max:60}):null;
const db=native?null:new PGlite();
const q=<T=Record<string,unknown>>(sql:string,params:unknown[]=[])=>(
  native?pool.query(sql,params):db!.query<T>(sql,params)) as Promise<{rows:T[]}>;
const exec=(sql:string)=>native?pool.query(sql):db!.exec(sql);
const f=fixture(q,exec),desk=f.desk;
const row=async(sql:string,...p:unknown[])=>(await q(sql,p)).rows[0];
const scan=(r:string,code:string)=>desk.submit(r,code,{action:"redeem"});
const fail=(r:string,code:string)=>desk.submit(r,code,{action:"failure",reason:"ran_out"});
const support=async(id:string,action:string,incident:string|null=null,note:string|null=null)=>
  (await row("select hd_inventory.support_action($1,$2,$3,$4,$5) outcome",f.admin,id,action,incident,note)).outcome as string;
const counts=(r:string)=>row("select paid_units,held_units,first_sold_out_at from hd_inventory.drop_runs where id=$1",r);
const cancel=(r:string)=>q("select hd_inventory.cancel_run($1,$2)",[f.admin,r]);
const number=async(sql:string,...p:unknown[])=>Number((await row("select count(*) n from hd_inventory."+sql,...p)).n);
const successful:TestRefundProvider={lookup:async()=>null,create:async(data,key)=>({...data,id:"re_"+key.replaceAll("-",""),status:"succeeded"})};
async function drain(){
  for(let n=0;n<100;n++){if(!await processRefund(q,successful))return;}
  assert.fail("Too many refunds");
}
before(async()=>{await f.init()});
after(async()=>native?pool.end():db!.close());

test("[#321 RD-01] T-33 scope, window, canonical QR, duplicate time, session throttle and privacy",async()=>{
  const r=await f.run(),c=await f.hold(r,3),key=await f.pay(c),url=passUrl(origin,key.token);
  assert.equal(extractToken(url,origin),key.token);
  assert.equal(extractToken(url+"?next=elsewhere",origin),"");
  assert.equal(extractToken(url.replace("staging","evil"),origin),"");
  assert.equal((await scan(r.id,url)).result,"outside_window");
  assert.deepEqual(await desk.list(r.id),[]);
  await f.window(r.id);
  const other=cashier(q,f.wrong,origin);
  await assert.rejects(other.submit(r.id,url,{action:"redeem"}),/Staff sign-in/);
  await assert.rejects(other.list(r.id),/Staff sign-in/);
  await assert.rejects(cashier(q,randomUUID(),origin).list(r.id),/Staff sign-in/);
  await assert.rejects(q("select hd_inventory.cancel_run($1,$2)",[f.staff,r.id]),/Staff sign-in/);
  const list=await desk.list(r.id);
  assert.deepEqual(Object.keys(list[0]).sort(),["pass_code","picked_up_at","state","units"]);
  assert.equal(list[0].units,3);
  const first=await scan(r.id,url),replay=await scan(r.id,key.code.toLowerCase());
  assert.equal(first.result,"redeemed");assert.equal(first.quantity,3);
  assert.equal(replay.result,"already_redeemed");assert.deepEqual(first.pickup_time,replay.pickup_time);
  assert.equal((await createPassStore(q).read(key.token))?.pass_code,null);
  assert.equal((await fail(r.id,key.code)).result,"already_redeemed");
  assert.equal(await number("incidents where claim_id=$1 and kind='used_refund_request'",c.id),1);
  for(let i=0;i<5;i++)assert.equal((await scan(r.id,"bad")).result,"invalid_pass");
  assert.equal((await scan(r.id,url)).result,"rate_limited");
  await q("update hd_inventory.bad_scans set attempted_at=now()-interval '2 minutes'");
  assert.equal((await scan(r.id,key.code)).result,"already_redeemed");
  assert.equal(await number("pickups where claim_id=$1",c.id),1);
});
test("[#321 RD-01] T-78 exactly one winner across competing pickup and refund commands",async()=>{
  const r=await f.run(12),keys=[];
  for(let i=0;i<12;i++)keys.push(await f.pay(await f.hold(r)));
  await f.window(r.id);
  const peer=randomUUID();
  await q("insert into hd_inventory.verified_gate_sessions(id,principal_id,expires_at) select $1,principal_id,expires_at from hd_inventory.verified_gate_sessions where id=$2",[peer,f.staff]);
  const peerDesk=cashier(q,peer,origin);
  await Promise.all(keys.map(async(k,i)=>{
    const a=()=>scan(r.id,k.code),b=()=>peerDesk.submit(r.id,k.token,{action:"failure",reason:"wrong_item"});
    const results=await Promise.all(i%2?[a(),b()]:[b(),a()]);
    assert.equal(results.filter(x=>["redeemed","refund_pending"].includes(x.result)).length,1);
    assert.equal(results.filter(x=>["already_redeemed","refunded"].includes(x.result)).length,1);
  }));
  assert.equal(await number("claims where run_id=$1 and status in ('used','refund_pending')",r.id),12);
  assert.equal(await number("pickups p join hd_inventory.refunds x on p.claim_id=x.claim_id where true"),0);
  await drain();
  await q("select hd_inventory.review_restaurant($1,$2,'reviewed')",[f.admin,f.seller]);
});
test("[#321 RD-01] T-79 T-83 offline timestamps, conflicts, late entries and goodwill for no-shows",async()=>{
  const r=await f.run(),a=await f.hold(r),b=await f.hold(r),c=await f.hold(r);
  const ka=await f.pay(a),kb=await f.pay(b),kc=await f.pay(c);
  await f.window(r.id,2);
  assert.equal((await scan(r.id,ka.code)).result,"expired");
  const offline=(code:string,hours:number)=>desk.submit(r.id,code,{action:"offline",pickedUpAt:new Date(Date.now()-hours*3600000).toISOString()});
  assert.equal((await offline(ka.code,4)).result,"invalid_offline_time");
  assert.equal((await offline(ka.code,2)).result,"redeemed");
  assert.equal((await offline(ka.code,2)).result,"already_redeemed");
  assert.equal((await row("select offline from hd_inventory.pickups where claim_id=$1",a.id)).offline,true);
  await support(b.id,"goodwill");
  assert.equal((await offline(kb.code,2)).result,"refunded");
  assert.equal(await number("incidents where kind='offline_conflict'"),2);
  await f.window(r.id,27);
  assert.equal((await offline(kc.code,27)).result,"invalid_offline_time");
  assert.equal((await row("select hd_inventory.close_no_shows($1) n",r.id)).n,1);
  assert.equal(await number("refunds where claim_id=$1",c.id),0);
  await q("insert into hd_inventory.disbursed_claim_amounts values($1,'restaurant',2720,gen_random_uuid())",[c.id]);
  await support(c.id,"goodwill");await drain();
  assert.equal(await number("refund_adjustments where claim_id=$1",c.id),0);
  assert.equal((await row("select bearer from hd_inventory.refunds where claim_id=$1",c.id)).bearer,"hellodrop");
  assert.equal((await counts(r.id)).paid_units,3);
});
test("[#321 RD-02] T-27 50 checkouts race cancellation with payment and expiry, no duplicated pass or refund",async()=>{
  const r=await f.run(50);
  const claims=await Promise.all(Array.from({length:50},()=>f.hold(r)));
  await Promise.all(claims.map(c=>f.db.bind(f.binding(c))));
  await Promise.all(claims.slice(0,10).map(c=>f.pay(c)));
  const issued=await q<{pass_token:string}>("select pass_token from hd_inventory.claims where run_id=$1 and pass_token is not null",[r.id]);
  const when=new Date();
  await Promise.all([cancel(r.id),...claims.slice(10,30).map(c=>f.pay(c,when)),cancel(r.id)]);
  await assert.rejects(f.hold(r),/Run not open/);
  const live=new Map(claims.slice(30).map(c=>[f.binding(c).sessionId,c]));
  const expired=new Set<string>();
  const provider={
    async retrieve(id:string){const c=live.get(id)!;return {binding:f.binding(c),status:expired.has(id)?"expired":"open",paymentStatus:"unpaid",paymentId:null}},
    async expire(id:string){expired.add(id)}
  } as unknown as TestStripe;
  const result=await createCheckoutService(f.db,provider).runDue(100);
  assert.deepEqual(result.errors,[]);assert.equal(expired.size,20);
  await Promise.all(claims.slice(10,30).map(c=>f.pay(c,when)));
  await cancel(r.id);await drain();
  assert.equal(await number("claims where run_id=$1 and status='refunded'",r.id),30);
  assert.equal(await number("claims where run_id=$1 and status='expired'",r.id),20);
  assert.equal(await number("refunds f join hd_inventory.claims c on f.claim_id=c.id where c.run_id=$1 and f.attempts=1",r.id),30);
  for(const p of issued.rows)assert.equal((await createPassStore(q).read(p.pass_token))?.pass_code,null);
  const totals=await counts(r.id);assert.equal(totals.held_units,0);assert.equal(totals.paid_units,0);
});
test("[#321 RD-03] T-30 T-31 sold-out reopens once, full amount, failed provider, hourly retry, stale and duplicate responses",async()=>{
  const r=await f.run(5),a=await f.hold(r,4),b=await f.hold(r);
  const key=await f.pay(a);await f.pay(b);
  const first=(await counts(r.id)).first_sold_out_at;
  await support(a.id,"platform_error");await support(a.id,"platform_error");
  assert.equal((await counts(r.id)).paid_units,1);
  assert.equal((await createPassStore(q).read(key.token))?.pass_code,null);
  await f.pay(await f.hold(r,4));assert.deepEqual((await counts(r.id)).first_sold_out_at,first);
  assert.equal(await processRefund(q,{...successful,create:async(data)=>({...data,status:"failed",id:null})}),"failed");
  assert.equal(await processRefund(q,successful),null);
  assert.equal(await number("refunds where claim_id=$1 and next_at>now()+interval '59 minutes'",a.id),1);
  assert.equal(await number("claim_effects where claim_id=$1 and kind='refund_admin_alert'",a.id),1);
  await q("update hd_inventory.refunds set next_at=now() where claim_id=$1",[a.id]);
  const lease=await row("select * from hd_inventory.lease_refund()");
  assert.equal(lease.amount_cents,12800);
  await assert.rejects(q("select hd_inventory.finish_refund($1,$2,1,'completed','re_bad')",[lease.attempt_id,lease.payment_ref]),/mismatch/);
  await q("update hd_inventory.refunds set lease_until=now()-interval '1 minute' where claim_id=$1",[a.id]);
  assert.equal(await processRefund(q,{lookup:async payment=>({id:"re_recovered",amount:12800,payment_intent:payment,status:"succeeded"}),create:async()=>{throw Error("unexpected duplicate")}}),"completed");
  assert.equal((await row("select hd_inventory.finish_refund($1,$2,12800,'completed','re_stale') applied",lease.attempt_id,lease.payment_ref)).applied,false);
  assert.equal(await number("refunds where claim_id=$1 and state='completed' and provider_ref='re_recovered'",a.id),1);
});
test("[#321 RD-03] T-36 T-37 T-77 incidents, support lookup, pause, admin review and restaurant adjustment handoff",async()=>{
  const r=await f.run(),a=await f.hold(r),b=await f.hold(r),c=await f.hold(r);
  const ka=await f.pay(a),kb=await f.pay(b),kc=await f.pay(c);await f.window(r.id);
  await scan(r.id,ka.code);
  await q("insert into hd_inventory.disbursed_claim_amounts values($1,'restaurant',2720,gen_random_uuid()),($1,'creator',100,gen_random_uuid())",[a.id]);
  await assert.rejects(support(a.id,"restaurant_failure"),/incident/);
  const incident=await support(a.id,"open",null,"wrong_item");
  assert.equal(await support(a.id,"restaurant_failure",incident),"refund_pending");
  assert.equal((await fail(r.id,kb.code)).result,"refund_pending");
  assert.equal((await scan(r.id,kb.code)).result,"refunded");
  assert.equal((await scan(r.id,kc.code)).result,"redeemed");
  assert.equal(await number("restaurant_reviews where restaurant_id=$1 and reviewed_at is null",f.seller),1);
  const future=await f.run();
  await q("update hd_inventory.restaurant_reviews set paused_at=now()-interval '5 days' where restaurant_id=$1",[f.seller]);
  await assert.rejects(f.hold(future),/review pending/);
  await q("select hd_inventory.review_restaurant($1,$2,'remediation verified')",[f.admin,f.seller]);
  await f.hold(future);
  await drain();
  assert.equal(await number("claim_effects where claim_id=$1 and kind='restaurant_settlement_review'",a.id),1);
  assert.deepEqual((await q("select recipient,amount_cents from hd_inventory.refund_adjustments where claim_id=$1 order by recipient",[a.id])).rows,
    [{recipient:"creator",amount_cents:-100},{recipient:"restaurant",amount_cents:-2720}]);
  assert.equal((await row("select * from hd_inventory.support_lookup($1,$2)",f.admin,ka.code)).status,"refunded");
  await assert.rejects(q("select * from hd_inventory.support_cases($1)",[f.staff]),/Staff sign-in/);
  assert.ok((await q("select * from hd_inventory.support_cases($1)",[f.admin])).rows.length);
  assert.equal(await support(a.id,"resolve",incident,"Replacement confirmed"),"resolved");
  assert.equal(await number("incidents where id=$1 and resolved_at is not null",incident),1);
});
test("[#321 RD-03] unexpected closure cancels current runs only at that restaurant",async()=>{
  const r=await f.run(),second=await f.run(),other=await f.run(5,f.other);
  const a=await f.hold(r),b=await f.hold(second),d=await f.hold(other);
  const key=await f.pay(a);await f.pay(b);await f.pay(d);await f.window(r.id);
  await desk.submit(r.id,key.code,{action:"failure",reason:"closed"});
  assert.equal(await number("drop_runs where id in ($1,$2) and cancelled_at is not null",r.id,second.id),2);
  assert.equal(await number("drop_runs where id=$1 and cancelled_at is not null",other.id),0);
  await drain();
});
