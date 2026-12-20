import "./settlement-concurrency";
import {test,before,after} from "node:test";
import assert from "node:assert/strict";
import {PGlite} from "@electric-sql/pglite";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomUUID,createHash} from "node:crypto";
import {setupRedemptionFixture} from "./redemption-refund-fixture";
import {testOperations,checkTestIsolation,ownerTestVisibility,type ExportSnapshot,type TestPaymentRow} from "../../lib/commerce/settlement-candidate";
import {paymentCandidate} from "../../lib/commerce/payment-pass-candidate";
import {cashierCandidate,refundAdminCandidate,refundWorkerCandidate,simulatedRefundProvider,simulateNextRefund} from "../../lib/commerce/redemption-refund-candidate";
import {assertTransactionalSmsAllowed} from "../../lib/env/guards";
const dir=mkdtempSync(join(tmpdir(),"hd-322-"));
const open=(username="postgres")=>new PGlite({dataDir:dir,database:"template1",username});
let db=open();
const q=(sql:string,params?:unknown[])=>db.query<Record<string,unknown>>(sql,params);
const val=async(sql:string,...params:unknown[])=>(await q(sql,params)).rows[0]?.v;
const ops=testOperations({query:q},{query:q}),payment=paymentCandidate({query:q}),cashier=cashierCandidate({query:q});
const admin=refundAdminCandidate({query:q}),worker=refundWorkerCandidate({query:q}),provider=simulatedRefundProvider();
const login=async(role:string,fn:()=>Promise<void>)=>{
  await db.close(); db=open(role);
  try{await fn();}finally{await db.close();db=open();}
};
const asAdmin=(fn:()=>Promise<void>)=>login("test_refund_admin",fn);
const fixtureGrants=`
grant execute on function hd_inventory.admin_start_test_settlement(uuid),hd_inventory.admin_test_statements(text),
hd_inventory.admin_test_pause(text,uuid,boolean),hd_inventory.admin_test_reconcile(uuid) to test_refund_admin;
grant execute on function hd_inventory.prepare_test_settlement(uuid),hd_inventory.import_test_export(uuid,jsonb),
hd_inventory.simulate_test_transfer(uuid,boolean),hd_inventory.reconcile_test_transfer(uuid),
hd_inventory.test_job_result(text,timestamptz,text),hd_inventory.report_test_fault(text,uuid),hd_inventory.monitor_test_ops(),hd_inventory.invoice_test_debits(uuid) to test_worker;
`;
let runs:string[],seller:string,area:string;
before(async()=>{
  const files=["001_inventory","002_reservations","003_payment_passes","004_redemption_refunds","005_settlement"];
  const ddl=files.map(f=>readFileSync("db/candidates/"+f+".sql","utf8")).join("\n");
  await db.exec("create role anon;create role authenticated;create role service_role bypassrls;");
  await db.exec("begin;"+ddl+" rollback;");
  assert.equal(await val("select to_regclass('hd_inventory.test_transfers') v"),null);
  await db.exec(ddl+
    setupRedemptionFixture.replace("18 seconds","1 day").replace("now()+interval '1 day',\n now()+interval '2 days'","now()+interval '36 hours',\n now()+interval '2 days'")+fixtureGrants);
  const rows=(await q("select id,offer_version from hd_inventory.drop_runs order by quantity desc,id")).rows;
  runs=rows.map(r=>String(r.id));seller=String(await val("select id v from hd_inventory.restaurants where slug='seller'"));
  area=String(await val("select id v from hd_inventory.areas"));
  for(const [role,action] of [["test_restaurant","confirm"],["test_founder","authorize"]]){
    await login(role,async()=>{for(const r of rows)await q("select hd_inventory."+action+"_offer($1,$2)",[r.id,r.offer_version]);});
  }
  // Move clocks only on disposable, synthetic offers. Production DDL leaves guards intact.
  await db.exec("alter table hd_inventory.drop_runs disable trigger user;update hd_inventory.drop_runs set opens_at=now()-interval '7 days';alter table hd_inventory.drop_runs enable trigger user;update hd_inventory.checkout_control set test_enabled=true,paused=false");
});
after(async()=>{try{await db.close()}finally{rmSync(dir,{recursive:true,force:true})}});
async function windowFor(run:string,hoursSinceEnd:number){
  await db.exec("alter table hd_inventory.drop_runs disable trigger user");
  try{await q("update hd_inventory.drop_runs set closes_at=now()-make_interval(hours=>$2+4),use_starts_at=now()-make_interval(hours=>$2+2),use_ends_at=now()-make_interval(hours=>$2) where id=$1",[run,hoursSinceEnd]);}
  finally{await db.exec("alter table hd_inventory.drop_runs enable trigger user");}
}
const hold=async(run:string,n:number)=>String(await val("select hd_inventory.reserve_test_hold($1,$2,$3,$4,1)->>'id' v",run,
  "+1202555"+String(100+n).padStart(4,"0"),createHash("sha256").update("sample"+n).digest("hex"),randomUUID()));
function row(n:number):TestPaymentRow{return {session:"cs_test_r"+n,intent:"pi_r"+n,currency:"usd",amount:2500,refunded:0,chargeback:0,processing:103};}
const report=(run:string,payments:TestPaymentRow[]):ExportSnapshot=>({run,payments,complete:true,livemode:false});
async function pay(id:string,n:number,completedAt=Date.now()){
  const p=row(n);
  const event={id:"evt_r"+n,kind:"paid" as const,livemode:false as const,claimId:id,sessionId:p.session,intentId:p.intent,
    amountCents:p.amount,currency:p.currency,completedAt:new Date(Math.floor(completedAt/1000)*1000).toISOString()};
  assert.equal(await payment.process(await payment.enqueue(event)),"fulfilled");
}
async function sell(run:string,n:number){const id=await hold(run,n);await pay(id,n);return id;}
const finishRefund=async()=>assert.equal(await simulateNextRefund(worker,provider,"succeeded"),true);

test("[#322 RD-01] C-18 C-19 C-24 O-9 O-12 T-28 T-29 T-41 accurate final count, late confirmation, mismatch, dual simulated alerts",async()=>{
  const run=runs[0];await sell(run,1);const pending=await hold(run,2);
  await q("update hd_inventory.claims set created_at=now()-interval '22 minutes',hold_expires_at=now()-interval '17 minutes' where id=$1",[pending]);
  await windowFor(run,-1);
  await asAdmin(async()=>{
    const f=await ops.checkRun(run) as Record<string,unknown>;
    assert.equal(f.initialCount,1);assert.equal(f.excludedAtCutoff,1);assert.equal(f.matched,false);
    await assert.rejects(ops.simulate(randomUUID()),/permission denied/);
  });
  await ops.job("payment_check",new Date(Date.now()-120000).toISOString(),"failed");
  await ops.job("no_heartbeat",new Date(Date.now()-120000).toISOString(),"scheduled");
  const attempt=randomUUID();
  for(const kind of ["payment_signature","sms_signature","payout_failed"]) {
    await q("select hd_inventory.report_test_fault($1,$2)",[kind,attempt]);
    await q("select hd_inventory.report_test_fault($1,$2)",[kind,attempt]);
  }
  await ops.monitor();assert.equal(await ops.monitor(),0);
  for(const kind of ["job_failed","job_late","stale_hold","reconciliation_mismatch","payment_signature","sms_signature","payout_failed"]){
    assert.equal(await val("select count(distinct channel)::int v from hd_inventory.ops_alerts a join hd_inventory.simulated_receipts s on s.alert_key=a.key where a.category=$1 and s.recipient='test-admin' and s.received_at-a.raised_at<=interval '5 minutes'",kind),2);
  }
  await pay(pending,2,Date.now()-1200000);
  await login("test_worker",async()=>{
    assert.equal(await ops.importSnapshot(report(run,[row(1)])),false);
    assert.equal(await ops.importSnapshot(report(run,[row(1),row(2)])),true);
    await assert.rejects(ops.importSnapshot(report(run,[row(1),row(1)])),/Duplicate/);
    await assert.rejects(ops.importSnapshot({...report(run,[]),livemode:true} as unknown as ExportSnapshot),/complete test/);
  });
  await asAdmin(async()=>{
    const f=await ops.checkRun(run) as Record<string,unknown>;
    assert.equal(f.initialCount,1);assert.equal(f.currentCount,2);assert.equal(f.phoneConfirmations,1);assert.equal(f.matched,true);
    assert.deepEqual(await ops.checkRun(run),f);
  });
  // Simulate a legacy paid order missing both pass and refund.
  await q("delete from hd_inventory.pass_delivery_jobs where claim_id=$1",[pending]);
  await q("delete from hd_inventory.private_passes where claim_id=$1",[pending]);
  await ops.importSnapshot(report(run,[row(1),row(2)]));
  assert.equal(await val("select state v from hd_inventory.claims where id=$1",pending),"refund_pending");
  await finishRefund();
  assert.equal(await ops.importSnapshot(report(run,[row(1),row(2)])),false);
  assert.equal(await ops.importSnapshot(report(run,[row(1),{...row(2),refunded:2500}])),true);
});

test("[#322 RD-02] R-13–R-24 C-25 C-31 T-38 T-80 T-81 T-82 T-85 $170 net, retry, durable recovery, $21.25 adjustment",async()=>{
  const run=runs[1],next=runs[2],ids:string[]=[];
  for(let n=10;n<20;n++)ids.push(await sell(run,n));
  await sell(next,20);
  assert.equal(await ops.prepare(run),null);
  await windowFor(run,-1);
  const code=String(await val("select text_code v from hd_inventory.private_passes where claim_id=$1",ids[3]));
  await login("test_cashier",async()=>{assert.equal((await cashier.redeem(code)).status,"used");});
  await windowFor(run,1);
  const sid=String(await ops.prepare(run));assert.equal(await ops.prepare(run),sid);
  await asAdmin(async()=>{
    assert.equal(await ops.start(run),"delay");
    for(const id of ids.slice(0,2))assert.equal(await admin.refund(id,null,true),true);
  });
  await windowFor(run,49);
  await asAdmin(async()=>assert.equal(await ops.start(run),"pending_refund"));
  await finishRefund();await finishRefund();
  await asAdmin(async()=>assert.equal(await ops.start(run),"reconciliation_required"));
  const rows=ids.map((_,i)=>({...row(i+10),refunded:i<2?2500:0,chargeback:i===3?2500:0}));
  assert.equal(await ops.importSnapshot(report(run,rows)),true);
  assert.equal(await val("select effect v from hd_inventory.fulfilment_effects where effect_key='chargeback:cs_test_r13'"),"earning_void_or_clawback");
  await asAdmin(async()=>assert.equal(await ops.start(run),"sending"));
  await login("test_worker",async()=>assert.equal(await ops.simulate(sid,true),"failed"));
  await asAdmin(async()=>assert.equal(await ops.start(run),"reconcile_first"));
  assert.equal(await ops.reconcile(sid),"pending");assert.equal(await ops.prepare(run),sid);
  await asAdmin(async()=>assert.equal(await ops.start(run),"sending"));
  await ops.importSnapshot(report(run,[...rows].reverse()));
  assert.equal(await ops.simulate(sid),"accepted");
  // Commit provider receipt then restart before marking the settlement complete.
  await db.close();db=open();
  await asAdmin(async()=>assert.equal(await ops.start(run),"reconcile_first"));
  assert.equal(await ops.simulate(sid),"accepted");
  assert.equal(await ops.reconcile(sid),"completed");assert.equal(await ops.reconcile(sid),"completed");
  assert.equal(await val("select count(*)::int v from hd_inventory.test_transfers where settlement_id=$1",sid),1);
  assert.equal(await val("select count(*)::int v from hd_inventory.test_statement_outbox where settlement_id=$1",sid),1);
  await asAdmin(async()=>{
    const list=await ops.statements("completed") as {statement:Record<string,unknown>}[];
    assert.deepEqual(list[0].statement,{gross:25000,refunds:5000,eligible:20000,commission:3000,net:17000,
      processing:1030,creatorFees:0,adjustments:[],chargebacks:2500,currency:"usd"});
    assert.equal(await admin.openIncident(ids[2],"wrong_item"),true);
    assert.equal(await admin.refund(ids[2],"failure:"+ids[2]),true);
    assert.equal(await admin.refund(ids[4],null,true),true);
  });
  await finishRefund();await finishRefund();
  assert.equal(await val("select sum(cents)::int v from hd_inventory.test_debits"),2125);
  await windowFor(next,49);
  const sid2=String(await ops.prepare(next));
  await ops.importSnapshot(report(next,[row(20)]));
  await asAdmin(async()=>assert.equal(await ops.start(next),"sending"));
  assert.equal(await ops.simulate(sid2),"accepted");assert.equal(await ops.reconcile(sid2),"completed");
  assert.equal(await val("select cents v from hd_inventory.test_transfers where settlement_id=$1",sid2),0);
  assert.equal(await val("select count(*)::int v from hd_inventory.test_debit_lines where cents=2125"),1);
  assert.equal(await val("select hd_inventory.invoice_test_debits($1) v",seller),0);
  assert.equal(await val("select count(*)::int v from hd_inventory.audit where action='settlement_started'"),3);
});

test("[#322 RD-03] O-10 O-11 N-10 T-40 pause blocks holds, held payment and existing pass still redeem, browser roles denied",async()=>{
  const run=runs[3],id=await hold(run,30);
  for(const [scope,target] of [["area",area],["run",run],["global",null]] as const){
    await asAdmin(async()=>{await ops.pause(scope,target,true);});
    await assert.rejects(hold(run,31),/paused/);
    if(scope!=="global")await asAdmin(async()=>{await ops.pause(scope,target,false);});
  }
  await pay(id,30);await windowFor(run,-1);
  const token=String(await val("select token v from hd_inventory.private_passes where claim_id=$1",id));
  assert.equal((await payment.pass(token) as {available:boolean}).available,true);
  await login("test_cashier",async()=>{assert.equal((await cashier.redeem(token)).status,"used");await assert.rejects(ops.statements(),/permission denied/);});
  await login("service_role",async()=>{await assert.rejects(ops.start(run),/permission denied/);await assert.rejects(q("select * from hd_inventory.test_transfers"),/permission denied/);});
  await asAdmin(async()=>{await ops.pause("global",null,false);});
  assert.equal(await val("select count(*)::int v from hd_inventory.test_pause_history"),6);
});

test("[#322 RD-03] O-13–O-16 N-13 T-84 isolated credential fixtures and hidden owner-only decision, no live checkout",()=>{
  const stage={database:"teststage123",paymentAccount:"sandbox-pay",smsAccount:"sandbox-sms"};
  const production={database:"testprod123",paymentAccount:"prod-fixture-pay",smsAccount:"prod-fixture-sms"};
  const env={HELLODROP_ENV:"staging",LIVE_PAYMENTS:"off",STRIPE_SECRET_KEY:"sk_test_fixture",
    HELLODROP_STAGING_SUPABASE_REF:stage.database,HELLODROP_PRODUCTION_SUPABASE_REF:production.database,NEXT_PUBLIC_SUPABASE_URL:"https://teststage123.supabase.co"};
  assert.deepEqual(checkTestIsolation(env,stage,production),{testOnly:true,ownerGatesVerified:false});
  for(const k of Object.keys(stage) as (keyof typeof stage)[])assert.throws(()=>checkTestIsolation(env,stage,{...production,[k]:stage[k]}));
  for(const change of [{HELLODROP_ENV:"production"},{LIVE_PAYMENTS:"on"},{STRIPE_SECRET_KEY:"sk_live_fixture"},{HELLODROP_ALLOW_SMS:"true"}]){
    assert.throws(()=>checkTestIsolation({...env,...change},stage,production));
  }
  assert.throws(()=>assertTransactionalSmsAllowed("+12025550100",env));
  const access={hidden:true,directLink:true,verifiedPhone:"+12025550100",allowed:new Set(["+12025550100"])};
  const owner={...env,LIVE_PAYMENTS:"owner_only"};
  assert.equal(ownerTestVisibility(owner,access),"owner_test");
  for(const change of [{hidden:false},{directLink:false},{verifiedPhone:null},{allowed:new Set<string>()}]){
    assert.equal(ownerTestVisibility(owner,{...access,...change}),"Back soon");
  }
  assert.equal(ownerTestVisibility({...owner,CLAIMS_PAUSED:"on"},access),"Back soon");
  assert.equal(ownerTestVisibility(env,access),"Back soon");
});

test("[#322 RD-02] C-31 R-21 R-23 T-38 T-81 refund between sending and confirmation, invoice once after 30 days",async()=>{
  const run=runs[4];
  const one=await sell(run,40),two=await sell(run,41);
  await windowFor(run,50);
  const id=String(await ops.prepare(run));
  await ops.importSnapshot(report(run,[row(40),row(41)]));
  await q("update hd_inventory.test_exports set observed_at=now()-interval '16 minutes' where run_id=$1",[run]);
  await asAdmin(async()=>assert.equal(await ops.start(run),"reconciliation_required"));
  await ops.importSnapshot(report(run,[row(40),row(41)]));
  await asAdmin(async()=>{
    assert.equal(await ops.start(run),"sending");
    assert.equal(await admin.refund(one,null,true),true);
  });
  assert.equal(await ops.simulate(id),"failed");
  assert.equal(await ops.reconcile(id),"pending");
  await finishRefund();
  await ops.importSnapshot(report(run,[{...row(40),refunded:2500},row(41)]));
  await asAdmin(async()=>assert.equal(await ops.start(run),"sending"));
  assert.equal(await ops.simulate(id),"accepted");
  await asAdmin(async()=>{
    assert.equal(await admin.openIncident(two,"wrong_item"),true);
    assert.equal(await admin.refund(two,"failure:"+two),true);
  });
  await finishRefund();
  assert.equal(await ops.reconcile(id),"completed");
  assert.equal(await val("select cents v from hd_inventory.test_transfers where settlement_id=$1",id),2125);
  assert.equal(await val("select hd_inventory.invoice_test_debits($1) v",seller),0);
  await q("update hd_inventory.test_debits set created_at=now()-interval '31 days'");
  assert.equal(await val("select hd_inventory.invoice_test_debits($1) v",seller),1);
  assert.equal(await val("select hd_inventory.invoice_test_debits($1) v",seller),0);
  assert.equal(await val("select invoice_cents v from hd_inventory.test_debits where source_session='cs_test_r41'"),2125);
});
