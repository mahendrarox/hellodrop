import {presentFace} from "../../lib/feed/face";
import type {DropRun} from "../../lib/feed/model";
import {test,before,after} from "node:test";
import assert from "node:assert/strict";
import {PGlite} from "@electric-sql/pglite";
import {creatorFixture} from "../fixtures/creator";
import {processRefund} from "../../lib/commerce/cashier";
import {readFileSync} from "node:fs";
import {assertStripeKeyMode,assertSupabaseSeparation} from "../../lib/env/guards";
import {financeTick,finance,monitor,reconcileRun,type Receipt,type Simulator} from "../../lib/commerce/settlement";
const native=process.env.HD321_NATIVE_TEST==="1";
const pool=native?new (require("pg").Pool)({host:"127.0.0.1",port:54921,user:"hd321",password:process.env.HD321_DB_PASSWORD,database:"postgres",max:20}):null;
const db=native?null:new PGlite();
const q=<T=Record<string,unknown>>(sql:string,params:unknown[]=[])=>(
  native?pool.query(sql,params):db!.query<T>(sql,params)) as Promise<{rows:T[]}>;
const exec=(sql:string)=>native?pool.query(sql):db!.exec(sql);
const row=async(sql:string,...p:unknown[])=>(await q(sql,p)).rows[0];
const f=creatorFixture(q,exec);
before(async()=>{await f.init();await exec("begin;"+readFileSync("db/candidates/006_settlement.sql","utf8")+"commit;")});
after(async()=>native?pool.end():db!.close());
const run=(owner=f.seller,price=2500,note?:string)=>f.run(10,owner,price,(id,v)=>
  q("select hd_inventory.review_margin($1,$2,$3,103,0,$4)",[f.admin,id,v,note??null]));
async function sale(owner=f.seller,units=[1]){
  const r=await run(owner),claims=[];
  for(const quantity of units){
    const c=await f.hold(f.rawBuyer(),r,quantity);
    claims.push({...c,...await f.pay(c)});
  }
  return {id:r.id,claims};
}
const close=async(id:string,h=50)=>{
  await f.window(id,h);
  return (await row("select hd_inventory.close_run($1) id",id)).id;
};
const evidence=async(id:string)=>(await q(`select c.payment_ref payment,c.amount_cents amount,103 fee,'usd' currency,
  f.provider_ref refund,case when f.state='completed' then f.amount_cents else 0 end refunded,b.provider_ref dispute
  from hd_inventory.claims c left join hd_inventory.refunds f on f.claim_id=c.id
  left join hd_inventory.chargebacks b on b.claim_id=c.id where c.run_id=$1 and c.payment_ref is not null`,[id])).rows;
const check=async(id:string,rows?:unknown[])=>(await row("select hd_inventory.reconcile_money($1,$2) ok",id,JSON.stringify(rows??await evidence(id)))).ok;
const failClaim=async(id:string)=>{
  const incident=(await row("select hd_inventory.support_action($1,$2,'open',null,'wrong_item') id",f.admin,id)).id;
  await q("select hd_inventory.support_action($1,$2,'restaurant_failure',$3)",[f.admin,id,incident]);
};
const drain=async()=>{
  while(await processRefund(q,{lookup:async()=>null,create:async(data,key)=>({...data,id:"re_"+key.replaceAll("-",""),status:"succeeded"})})){}
};
test("[#322 RD-02] T-80 two full refunds, eight no-shows, completed payout",async()=>{
  const r=await sale(f.seller,[1,1,1,3,4]);
  await failClaim(r.claims[0].id);await failClaim(r.claims[1].id);
  const sid=await close(r.id);
  assert.equal(await check(r.id),false);
  const prepare=()=>row("select * from hd_inventory.prepare_settlement($1,$2)",f.admin,r.id);
  await assert.rejects(prepare(),/blocked/);
  await drain();
  assert.equal(await check(r.id),true);
  const s=await prepare();
  assert.deepEqual([s.id,s.gross,s.refunds,s.commission,s.net,s.processing,s.contribution],[sid,25000,5000,3000,17000,515,2485]);
  assert.equal((await row("select hd_inventory.finish_settlement($1,$2,'completed','tr_demo',17000,$3) result",sid,s.attempt,f.seller)).result,"completed");
});

const admin=finance(q,f.admin);
function bank(){
  const transfers=new Map<string,Receipt>(),keys:string[]=[];
  const provider:Simulator={
    lookup:async key=>transfers.get(key)??null,
    create:async request=>{
      keys.push(request.key);
      const result:Receipt={...request,ref:"tr_"+request.key.replaceAll("-",""),status:"completed"};
      transfers.set(request.key,result);return result;
    }
  };
  return {transfers,keys,provider};
}
const ready=async(id:string)=>{await close(id);assert.equal(await check(id),true)};
const report=async(id:string)=>(await admin.list(null,id))[0];
test("[#322 RD-02] T-81 R-21 R-23 prior net applies once, only to same restaurant, overdue invoice",async()=>{
  const a=await sale(f.seller,[1,1]),b=await sale(f.other),c=await sale(f.seller,[4,4]),d=await sale();
  const {provider}=bank();
  await ready(a.id);await admin.settle(a.id,provider);
  await failClaim(a.claims[0].id);await drain();
  assert.equal((await report(a.id)).recoverable,2125);
  await ready(b.id);await admin.settle(b.id,provider);
  assert.equal((await report(b.id)).net,2125);
  await ready(c.id);await admin.settle(c.id,provider);
  const s=await report(c.id);
  assert.deepEqual([s.net,s.debits,s.commission],[14875,[{run:a.id,amount:2125}],3000]);
  await failClaim(a.claims[1].id);await drain();
  await q("update hd_inventory.restaurant_debits set created_at=now()-interval '31 days' where claim_id=$1",[a.claims[1].id]);
  await ready(d.id);await admin.settle(d.id,provider);
  assert.equal((await report(d.id)).net,2125);
  await q("select hd_inventory.invoice_overdue()");
  assert.equal((await row("select count(*)::int n from hd_inventory.finance_outbox where topic='invoice' and run_id=$1",a.id)).n,1);
});
test("[#322 RD-02] T-38 T-85 lost response, concurrent retry, failed send and key reuse",async()=>{
  const a=await sale(),b=await sale(),{keys,provider}=bank();
  await ready(a.id);await ready(b.id);
  assert.equal(await admin.settle(a.id,{...provider,create:async t=>{await provider.create(t);throw Error("lost")}}),"sending");
  const results=await Promise.all(Array.from({length:12},()=>admin.settle(a.id,provider)));
  assert.equal(results.filter(v=>v==="completed").length,1);
  assert.equal(keys.length,1);
  assert.equal(await admin.settle(b.id,{...provider,create:async t=>{keys.push(t.key);return {...t,status:"failed",ref:""}}}),"failed");
  assert.equal(await admin.settle(b.id,provider),"completed");
  assert.equal(keys[1],keys[2]);assert.equal(keys[2],(await report(b.id)).id);
  assert.equal(await admin.settle(b.id,provider),"unchanged");
});
test("[#322 RD-02] T-79 T-82 creator costs, honored dispute and seller protection",async()=>{
  await q("update hd_inventory.creator_settings set enabled=true");
  const r=await run(),b=await f.verified(),p=await f.partner("testchef");
  await q("select hd_inventory.publish_creator_rates($1,$2,103)",[f.admin,r.id]);
  await f.pilot.tag(p,r.id);await f.click(b,p,r);
  const c=await f.hold(b,r),k=await f.pay(c);
  const n=await f.hold(f.rawBuyer(),r);await f.pay(n);
  await f.window(r.id);
  assert.equal((await f.desk.submit(r.id,k.code,{action:"redeem"})).result,"redeemed");
  await q("select hd_inventory.support_action($1,$2,'goodwill')",[f.admin,n.id]);await drain();
  await ready(r.id);await admin.settle(r.id,bank().provider);
  const s=await report(r.id);
  assert.deepEqual([s.creator_fees,s.net,s.protection,s.commission,s.contribution],[150,4250,2125,375,-2106]);
  for(let i=0;i<2;i++)await q("select hd_inventory.record_chargeback($1,'dp_honored',2500)",[c.id]);
  assert.equal((await row("select state from hd_inventory.creator_earnings where claim_id=$1",c.id)).state,"void");
  const after=await report(r.id);
  assert.deepEqual([after.net,after.recoverable,after.later_disputes],[4250,0,2500]);
});
test("[#322 RD-02] T-38 refund during an ambiguous transfer, no stale retry",async()=>{
  const a=await sale(),{provider,keys}=bank();
  await ready(a.id);
  await admin.settle(a.id,{...provider,create:async t=>{await provider.create(t);await failClaim(a.claims[0].id);await drain();throw Error("lost")}});
  assert.equal(await admin.settle(a.id,provider),"completed");
  assert.equal((await report(a.id)).recoverable,2125);assert.equal(keys.length,1);
  const zero=await sale();await ready(zero.id);
  assert.equal(await admin.settle(zero.id,provider),"completed");
  assert.equal((await report(zero.id)).net,0);assert.equal(keys.length,1);
  const b=await sale(f.other);await ready(b.id);
  await admin.settle(b.id,{...provider,lookup:async()=>{throw Error("offline")}});
  await failClaim(b.claims[0].id);await drain();await check(b.id);
  assert.equal(await admin.settle(b.id,provider),"failed");assert.equal(keys.length,1);
});
test("[#322 RD-01] C-18 C-19 unresolved hold excluded at deadline, confirmed correction only once",async()=>{
  const r=await run(),a=await f.hold(f.rawBuyer(),r,2),b=await f.hold(f.rawBuyer(),r,3);
  await f.pay(a);
  const shift=async(mins:number)=>exec(`begin;alter table hd_inventory.drop_runs disable trigger guard_offer;
    update hd_inventory.drop_runs set closes_at=now()-interval '${mins} minutes' where id='${r.id}';
    alter table hd_inventory.drop_runs enable trigger guard_offer;commit;`);
  const count=async()=>(await row("select hd_inventory.finalize_count($1) n",r.id)).n;
  await shift(1);assert.equal(await count(),null);await shift(16);assert.equal(await count(),2);
  await f.pay(b);assert.equal(await count(),2);
  await q("select hd_inventory.resolve_late_paid($1,true,'test-confirmation')",[b.id]);
  assert.equal(await count(),5);
  assert.equal((await row("select count(*)::int n from hd_inventory.finance_outbox where run_id=$1 and topic='count_changed'",r.id)).n,1);
});
test("[#322 RD-01] T-41 reconcile payment, orphan refund, monitor failed job and retry simulated alerts",async()=>{
  const a=await sale();await close(a.id);
  const rows=await evidence(a.id);
  assert.equal(await check(a.id,[]),false);
  await assert.rejects(admin.settle(a.id,bank().provider),/blocked/);
  const orphan={payment:"pi_orphan",amount:1400,currency:"usd",fee:36,refunded:0,refund:null as string|null};
  const keys:string[]=[];
  assert.equal(await reconcileRun(q,a.id,async()=>[...rows,orphan],async(order,key)=>{
    keys.push(key);orphan.refunded=order.amount_cents;orphan.refund="re_orphan";
  }),true);
  assert.deepEqual(keys,["orphan:pi_orphan"]);
  await assert.rejects(reconcileRun(q,a.id,async()=>{throw Error("unavailable")}),/unavailable/);
  await assert.rejects(admin.settle(a.id,bank().provider),/blocked/);
  const delivered:string[]=[];
  await monitor(q,async n=>{if(n.run_id===a.id&&n.topic==="job_failed"){
    if(n.channel==="sms")throw Error("offline");
    delivered.push(n.channel);
  }});
  await monitor(q,async n=>{if(n.run_id===a.id&&n.topic==="job_failed")delivered.push(n.channel)});
  assert.deepEqual(delivered,["email","sms"]);
  assert.equal((await row(`select count(*)::int n from hd_inventory.finance_outbox where topic='job_failed' and run_id=$1
    and simulated_at-queued_at<interval '5 minutes'`,a.id)).n,2);
});
test("[#322 RD-03] R-2 T-40 approval, staff isolation, all pause scopes and credential separation",async()=>{
  await assert.rejects(f.run(),/margin review/);
  await assert.rejects(run(f.seller,500),/founder budget/);
  const low=await run(f.seller,500,"Local experiment only");
  assert.equal((await row("select projected from hd_inventory.run_economics where run_id=$1",low.id)).projected,-178);
  const env={HELLODROP_ENV:"staging",NEXT_PUBLIC_SUPABASE_URL:"https://stagingprojectref.supabase.co",HELLODROP_PRODUCTION_SUPABASE_REF:"productionprojref"};
  assert.doesNotThrow(()=>assertSupabaseSeparation(env));
  assert.throws(()=>assertSupabaseSeparation({...env,HELLODROP_PRODUCTION_SUPABASE_REF:"stagingprojectref"}));
  assert.throws(()=>assertStripeKeyMode({HELLODROP_ENV:"staging",STRIPE_SECRET_KEY:"sk_live_"+"fake"}));
  assert.throws(()=>assertStripeKeyMode({HELLODROP_ENV:"production",STRIPE_SECRET_KEY:"sk_test_"+"fake"}));
  assert.equal((await row("select has_schema_privilege('service_role','hd_inventory','usage') ok")).ok,false);
  await assert.rejects(finance(q,f.staff).list());
  await assert.rejects(finance(q,f.staff).pause("global",null,true));
  const r=await run(),a=await f.hold(f.rawBuyer(),r);
  const area=(await row("select area_id from hd_inventory.restaurants where id=$1",f.seller)).area_id as string;
  const {face,now}=(await q<{face:DropRun;now:number}>("select to_jsonb(r) face,extract(epoch from clock_timestamp())*1000::float8 as now from hd_inventory.drop_runs r where id=$1",[r.id])).rows[0];
  const button=async(livePayments:"owner_only"|"on")=>presentFace(face,now,"America/Chicago",{
    livePayments,claimsPaused:(await row("select hd_inventory.claims_paused($1) paused",r.id)).paused===true,dropListEnabled:false
  }).action;
  assert.equal(await button("on"),"Claim for $25");
  assert.equal(await button("owner_only"),"Back soon");
  for(const [scope,target] of [["area",area],["run",r.id],["global",null]] as const){
    await admin.pause(scope,target,true);
    assert.equal(await button("on"),"Back soon");
    await assert.rejects(f.hold(f.rawBuyer(),r),/paused/);
    if(scope!=="global")await admin.pause(scope,target,false);
  }
  try{
    const key=await f.pay(a);await f.window(r.id);
    assert.equal((await row("select state from hd_inventory.read_private_pass($1)",key.token)).state,"paid");
    assert.equal((await f.desk.submit(r.id,key.code,{action:"redeem"})).result,"redeemed");
  }finally{await admin.pause("global",null,false)}
});
test("[#322 RD-02] R-15 T-38 fresh evidence and two full days required, incorrect receipt is never accepted",async()=>{
  const a=await sale(),{provider,keys}=bank();await close(a.id,2);await check(a.id);
  await assert.rejects(admin.settle(a.id,provider),/blocked/);
  await q("update hd_inventory.settlements set due_at=now(),checked_at=now()-interval '16 minutes' where run_id=$1",[a.id]);
  await assert.rejects(admin.settle(a.id,provider),/blocked/);
  await check(a.id);
  assert.equal(await admin.settle(a.id,{...provider,lookup:async key=>({key,ref:"tr_fake",currency:"usd",amount:2125,restaurant:f.other,status:"completed"})}),"sending");
  assert.equal(keys.length,0);
  assert.equal((await report(a.id)).transfer_ref,null);
});
test("[#322 RD-01] C-24 O-12 periodic worker, idempotent notices and overdue reconciliation",async()=>{
  const a=await sale();
  let calls=0;
  const notices:string[]=[];
  const tick=()=>financeTick(q,async id=>{if(id===a.id)calls++;return evidence(id)},async n=>{
    if(n.run_id===a.id)notices.push(n.topic);
  });
  await tick();await tick();assert.equal(calls,1);
  await q("update hd_inventory.finance_jobs set ok_at=now()-interval '16 minutes' where run_id=$1",[a.id]);
  await q("update hd_inventory.pass_delivery set state='alert' where claim_id=$1",[a.claims[0].id]);
  await monitor(q,async n=>{if(n.run_id===a.id)notices.push(n.topic)});
  await tick();assert.equal(calls,2);
  assert.equal(notices.filter(n=>n==="job_overdue").length,2);
  assert.equal(notices.filter(n=>n==="pass_undelivered").length,2);
});
