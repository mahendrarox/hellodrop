import "./reservation-concurrency";
import {before,after,test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createHash,randomUUID} from "node:crypto";
import {setTimeout as sleep} from "node:timers/promises";
import {PGlite} from "@electric-sql/pglite";
import {setupReservationFixture} from "./reservation-fixture";
import type {HeldClaim,HoldRequest} from "../../lib/commerce/test-checkout-candidate";
const dir=mkdtempSync(join(tmpdir(),"hd-319-"));
let db=new PGlite({dataDir:dir,database:"template1"});
const q=(sql:string,params?:unknown[])=>db.query<Record<string,unknown>>(sql,params);
const browser=(n:number)=>createHash("sha256").update(`synthetic-browser-${n}`).digest("hex");
const phone=(n:number)=>`+1202555${String(100+n).padStart(4,"0")}`;
let first:string,second:string;
const request=(runId:string,n:number,units=1,browserId=n):HoldRequest=>({runId,phone:phone(n),browserHash:browser(browserId),requestId:randomUUID(),units});
const reserve=async(r:HoldRequest)=>{const result=await q("select hd_inventory.reserve_test_hold($1,$2,$3,$4,$5) claim",[r.runId,r.phone,r.browserHash,r.requestId,r.units]);return result.rows[0].claim as HeldClaim};
const save=async(claim:HeldClaim,id:string,url:string|null=`https://checkout.stripe.com/c/pay/${id}`)=>{const result=await q("select hd_inventory.attach_test_session($1,$2,$3) claim",[claim.id,id,url]);return result.rows[0].claim as HeldClaim};
const expire=(claim:HeldClaim,id:string)=>q("select hd_inventory.release_expired_test_session($1,$2) released",[claim.id,id]);
const count=async(run:string)=>Number((await q("select held_units from hd_inventory.drop_runs where id=$1",[run])).rows[0].held_units);
async function login(role:string,fn:()=>Promise<void>){await db.close(); db=new PGlite({dataDir:dir,database:"template1",username:role});try{await fn()}finally{await db.close(); db=new PGlite({dataDir:dir,database:"template1"})}}
before(async()=>{
  const ddl=["001_inventory.sql","002_reservations.sql","009_offer_limits.up.sql","009_offer_limits.down.sql","009_offer_limits.up.sql"].map(f=>readFileSync(`db/candidates/${f}`,"utf8")).join("\n");
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls; begin; ${ddl} commit; ${setupReservationFixture}`);
  const rows=(await q("select r.id,r.offer_version,d.slug from hd_inventory.drop_runs r join hd_inventory.drops d on d.id=r.drop_id order by d.slug")).rows;
  first=String(rows[0].id);second=String(rows[1].id);
  for(const [role,action] of [["test_restaurant","confirm"],["test_founder","authorize"]])await login(role,async()=>{
    for(const r of rows)await q(`select hd_inventory.${action}_offer($1,$2)`,[r.id,r.offer_version]);
  });
  await sleep(Math.max(0,Number((await q("select extract(epoch from max(opens_at)-clock_timestamp())*1000 delay from hd_inventory.drop_runs")).rows[0].delay))+100);
});
after(async()=>{try{await db.close()}finally{rmSync(dir,{recursive:true,force:true})}});

test("[#319 RD-01] C-3 C-4 C-7 C-10 O-10 T-19 T-21 T-40 server price, pause, phone and browser limits",async()=>{
  await assert.rejects(reserve(request(second,0)),/disabled/);
  await q("update hd_inventory.checkout_control set test_enabled=true");
  await assert.rejects(reserve(request(second,0)),/paused/);
  await q("update hd_inventory.checkout_control set paused=false,paused_areas=array[(select id from hd_inventory.areas)]");
  await assert.rejects(reserve(request(second,0)),/paused/);
  await q("update hd_inventory.checkout_control set paused_areas='{}',paused_runs=array[$1::uuid]",[second]);
  await assert.rejects(reserve(request(second,0)),/paused/);
  await q("update hd_inventory.checkout_control set paused_runs='{}'");
  await assert.rejects(reserve(request(second,0,0)),/Invalid/);
  await assert.rejects(reserve({...request(second,0),phone:"bad"}),/Invalid/);
    await assert.rejects(reserve(request(second,0,3)),/Phone limit exceeded/);
  await assert.rejects(reserve(request(second,0,5)),/Invalid/);
  const hold=await reserve(request(second,1,2));
  assert.equal(hold.units,2);assert.equal(hold.unitCents,2500);assert.equal(await count(second),2);
  await assert.rejects(reserve(request(second,1,1,99)),/already open/);
  let id="cs_test_rate0";
  await save(hold,id);await expire(hold,id);
  for(let i=1;i<=2;i++){const next=await reserve(request(second,1,1,99+i));id=`cs_test_rate${i}`;await save(next,id);await expire(next,id)}
  await assert.rejects(reserve(request(second,1,1,103)),/rate limited/);
  for(let i=2;i<=4;i++){const next=await reserve(request(second,i,1,200));id=`cs_test_browser${i}`;await save(next,id);await expire(next,id)}
  await assert.rejects(reserve(request(second,5,1,200)),/rate limited/);
  assert.equal(await count(second),0);
  // Isolated paid-row fixture only: #320 will own the verified payment transition.
  const paid=await reserve(request(second,10,2));await save(paid,"cs_test_paidfixture");
  await q("update hd_inventory.claims set state='paid',provider_paid_at=now() where id=$1",[paid.id]);
  assert.equal((await q("select paid_units from hd_inventory.drop_runs where id=$1",[second])).rows[0].paid_units,2);
  await assert.rejects(reserve(request(second,10,1,301)),/Phone limit exceeded/);
  await assert.rejects(expire(paid,"cs_test_paidfixture"),/not an unpaid hold/);
  assert.equal(await count(second),0);
});

test("[#319 RD-02] C-7 C-8 C-9 T-20 T-22 five ledger holds, retried same browser, different browser denied",async()=>{
  const orders=Array.from({length:50},(_,i)=>request(first,i+20));
  const results=await Promise.allSettled(orders.map(reserve));
  const wins=results.flatMap((r,i)=>r.status==="fulfilled"?[{hold:r.value,request:orders[i]}]:[]);
  assert.equal(wins.length,5);assert.equal(await count(first),5);
  for(const r of results)if(r.status==="rejected")assert.match(r.reason.message,/No free units/);
  const winner=wins[0];
  assert.equal((await reserve(winner.request)).id,winner.hold.id);
  assert.equal((await reserve({...winner.request,requestId:randomUUID()})).id,winner.hold.id);
  await assert.rejects(reserve({...winner.request,browserHash:browser(999)}),/already open/);
  await assert.rejects(reserve({...winner.request,units:2}),/conflicts/);
  await assert.rejects(q("update hd_inventory.drop_runs set held_units=0 where id=$1",[first]),/match the claim ledger/);
  assert.deepEqual((await q("select count(*)::int n,sum(units)::int u from hd_inventory.claims where run_id=$1 and state='held'",[first])).rows,[{n:5,u:5}]);
});

test("[#319 RD-03] C-11 C-27 N-10 T-22 T-74 held session persists once and only matching terminal session can release",async()=>{
  const hold=await reserve(request(second,6));
  const attached=await save(hold,"cs_test_terminal");
  assert.equal((await save(hold,"cs_test_terminal")).sessionId,attached.sessionId);
  await assert.rejects(save(hold,"cs_test_different"),/different session/);
  await assert.rejects(expire(hold,"cs_test_different"),/Session mismatch/);
  // Advance only this synthetic fixture to a past deadline. Time alone does not release it.
  await q("update hd_inventory.claims set created_at=now()-interval '6 minutes',hold_expires_at=now()-interval '1 minute' where id=$1",[hold.id]);
  assert.equal(await count(second),1);
  const pending=await q("select hd_inventory.test_recovery_candidates() c");
  assert.ok(pending.rows.some(r=>(r.c as HeldClaim).id===hold.id));
  assert.equal((await expire(hold,"cs_test_terminal")).rows[0].released,true);
  assert.equal((await expire(hold,"cs_test_terminal")).rows[0].released,false);
  assert.equal(await count(second),0);
  for(const role of ["anon","authenticated","service_role","test_checkout","test_worker"]){
    await q(`set role ${role}`);
    try {
      await assert.rejects(q("select * from hd_inventory.claims"),/permission denied/);
      await assert.rejects(q("update hd_inventory.drop_runs set held_units=0"),/permission denied/);
      if(role!=="test_worker")await assert.rejects(expire(hold,"cs_test_terminal"),/permission denied/);
      if(role!=="test_checkout")await assert.rejects(reserve(request(second,7)),/permission denied/);
    }finally{await q("reset role")}
  }
});

test("[#319 RD-03] C-6 C-11 C-27 T-19 T-74 SQL hold through Stripe test request and terminal recovery",async()=>{
  const {sqlCheckoutCandidate}=await import("../../lib/commerce/sql-checkout-store-candidate");
  const {stripeTestProvider,startTestCheckout,recoverTestCheckout}=await import("../../lib/commerce/test-checkout-candidate");
  const connection=(role:string)=>({async query(sql:string,params?:unknown[]){await q(`set role ${role}`);try{return await q(sql,params)}finally{await q("reset role")}}});
  const store=sqlCheckoutCandidate(connection("test_checkout"),connection("test_worker"));
  const env={HELLODROP_ENV:"staging",LIVE_PAYMENTS:"on",STRIPE_SECRET_KEY:"sk_test_"+"synthetic"};
  const order=request(second,7,2);
  let claimId="",price=0,expired=false;
  const mock:typeof fetch=async(input,init)=>{
    if(String(input).endsWith("/sessions")&&init?.method==="POST"){
      const body=new URLSearchParams(init.body as URLSearchParams);claimId=String(body.get("metadata[claim_id]"));
      price=Number(body.get("line_items[0][price_data][unit_amount]"))*Number(body.get("line_items[0][quantity]"));
      assert.equal(new Headers(init.headers).get("Idempotency-Key"),claimId);
    }else if(String(input).endsWith("/expire")){expired=true}
    return Response.json({id:"cs_test_integration",livemode:false,mode:"payment",client_reference_id:claimId,metadata:{claim_id:claimId},amount_total:price,currency:"usd",
      status:expired?"expired":"open",payment_status:"unpaid",url:expired?null:"https://checkout.stripe.com/c/pay/cs_test_integration"});
  };
  const provider=stripeTestProvider(env,"https://staging.example",mock);
  assert.equal(await startTestCheckout(env,order,store,provider),"https://checkout.stripe.com/c/pay/cs_test_integration");
  assert.equal(price,5000);assert.equal(await count(second),2);
  await q("update hd_inventory.claims set created_at=now()-interval '6 minutes',hold_expires_at=now()-interval '1 minute' where id=$1",[claimId]);
  const pending=(await store.recoveryCandidates()).find(c=>c.id===claimId)!;
  assert.equal(await recoverTestCheckout(env,pending,store,provider,Date.now()),"expired");
  assert.equal(await count(second),0);
});
