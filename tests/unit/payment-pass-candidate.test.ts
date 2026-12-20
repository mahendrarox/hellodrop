import "./payment-concurrency";
import {before,after,test} from "node:test";
import assert from "node:assert/strict";
import {createHash,createHmac,randomUUID} from "node:crypto";
import {readFileSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {setTimeout as sleep} from "node:timers/promises";
import {PGlite} from "@electric-sql/pglite";
import jsQR from "jsqr";
import {PNG} from "pngjs";
import {setupReservationFixture} from "./reservation-fixture";
import {ingestWebhook,verifyTestWebhook,paymentCandidate,simulatePassDelivery,simulatedPhoneAuth,recoverPaymentEvidence,reconcileTestPaymentPage} from "../../lib/commerce/payment-pass-candidate";
import {privatePassQr,passUrl} from "../../lib/commerce/private-pass";
import type {HeldClaim} from "../../lib/commerce/test-checkout-candidate";

const dir=mkdtempSync(join(tmpdir(),"hd-320-"));
let db=new PGlite({dataDir:dir,database:"template1"});
const q=(sql:string,params?:unknown[])=>db.query<Record<string,unknown>>(sql,params);
const store=paymentCandidate({query:q});
const env={HELLODROP_ENV:"staging",STRIPE_SECRET_KEY:"sk_test_synthetic"};
const secret="whsec_synthetic_fixture_only";
const browser=(n:number)=>createHash("sha256").update("browser"+n).digest("hex");
const phone=(n:number)=>"+1202555"+String(100+n).padStart(4,"0");
let first:string,second:string;
const reserve=async(run:string,n:number,units=1,b=n)=>{
  const result=await q("select hd_inventory.reserve_test_hold($1,$2,$3,$4,$5) value",[run,phone(n),browser(b),randomUUID(),units]);
  return result.rows[0].value as HeldClaim;
};
const rawEvent=(id:string,c:HeldClaim,overrides:Record<string,unknown>={},created=Math.floor(Date.now()/1000),eventType="checkout.session.completed")=>({
  id:"evt_"+id,livemode:false,type:eventType,created,data:{object:{object:"checkout.session",id:"cs_test_"+id,
  livemode:false,status:"complete",mode:"payment",payment_status:"paid",payment_intent:"pi_"+id,
  client_reference_id:c.id,metadata:{claim_id:c.id},amount_total:c.unitCents*c.units,currency:"usd",
  customer_details:{email:"sample@example.invalid"},...overrides}}
});
const signed=(value:unknown)=>{const raw=Buffer.from(JSON.stringify(value)),t=Math.floor(Date.now()/1000);
  return {raw,header:"t="+t+",v1="+createHmac("sha256",secret).update(t+".").update(raw).digest("hex")};};
const enqueue=async(value:unknown)=>{const {raw,header}=signed(value);return ingestWebhook(env,secret,raw,header,store);};
async function login(role:string,fn:()=>Promise<void>){await db.close();db=new PGlite({dataDir:dir,database:"template1",username:role});try{await fn()}finally{await db.close();db=new PGlite({dataDir:dir,database:"template1"})}}
const counts=async(run:string)=>(await q("select paid_units,held_units from hd_inventory.drop_runs where id=$1",[run])).rows[0];
const value=async(sql:string,params?:unknown[])=>(await q(sql,params)).rows[0]?.value;
const setTiming=async(claim:HeldClaim,created:string,expires:string)=>q("update hd_inventory.claims set created_at=$2,hold_expires_at=$3 where id=$1",[claim.id,created,expires]);
const date=(offset:number)=>new Date(Date.now()+offset).toISOString();
before(async()=>{
  const ddl=["001_inventory.sql","002_reservations.sql","003_payment_passes.sql"].map(f=>readFileSync("db/candidates/"+f,"utf8")).join("\n");
  await db.exec("create role anon;create role authenticated;create role service_role bypassrls;"+ddl+setupReservationFixture);
  const rows=(await q("select r.id,r.offer_version,d.slug from hd_inventory.drop_runs r join hd_inventory.drops d on d.id=r.drop_id order by d.slug")).rows;
  first=String(rows[0].id);second=String(rows[1].id);
  for(const [role,action] of [["test_restaurant","confirm"],["test_founder","authorize"]])await login(role,async()=>{for(const r of rows)await q("select hd_inventory."+action+"_offer($1,$2)",[r.id,r.offer_version]);});
  await sleep(Math.max(0,Number(await value("select extract(epoch from max(opens_at)-clock_timestamp())*1000 value from hd_inventory.drop_runs")))+100);
  await q("update hd_inventory.checkout_control set test_enabled=true,paused=false");
});
after(async()=>{try{await db.close()}finally{rmSync(dir,{recursive:true,force:true})}});

let storedPass:Record<string,unknown>;
let buyerClaim:HeldClaim;
test("[#320 RD-01] C-13 C-14 C-27 T-24 T-25 T-74 raw signature, durable receipt, restart, metadata, duplicate and out-of-order notices",async()=>{
  buyerClaim=await reserve(second,1,2);
  const event=rawEvent("first",buyerClaim);
  const s=signed(event);
  assert.throws(()=>verifyTestWebhook(env,secret,Buffer.concat([s.raw,Buffer.from(" ")]),s.header),/signature/);
  assert.throws(()=>verifyTestWebhook(env,secret,s.raw,s.header,Date.now()+301_000),/timestamp/);
  assert.throws(()=>verifyTestWebhook({...env,HELLODROP_ENV:"production",STRIPE_SECRET_KEY:"sk_live_synthetic"},secret,s.raw,s.header),/staging-only/);
  assert.throws(()=>verifyTestWebhook(env,secret,signed({...event,livemode:true}).raw,signed({...event,livemode:true}).header),/test event/);
  const unpaid=rawEvent("unpaid",buyerClaim,{id:"cs_test_first",payment_status:"unpaid",status:"expired"},undefined,"checkout.session.expired");
  assert.equal(await store.process(await enqueue(unpaid)),"ignored");
  assert.deepEqual(await counts(second),{paid_units:0,held_units:2});
  const id=await ingestWebhook(env,secret,s.raw,s.header+",v1="+"0".repeat(64),store);
  assert.equal(await value("select result value from hd_inventory.payment_inbox where event_id=$1",[id]),"pending");
  assert.equal(await value("select count(*)::int value from hd_inventory.private_passes"),0);
  // Process restart after receipt commit, with no customer-browser callback.
  await db.close();db=new PGlite({dataDir:dir,database:"template1"});
  assert.deepEqual(await store.drain(),[]);
  assert.equal(await store.process(id),"fulfilled");
  assert.deepEqual(await counts(second),{paid_units:2,held_units:0});
  assert.equal(await enqueue(event),id);
  await assert.rejects(enqueue({...event,data:{object:{...event.data.object,amount_total:1}}}),/Conflicting event/);
  const duplicate={...event,id:"evt_other_notice"};
  assert.equal(await store.process(await enqueue(duplicate)),"fulfilled");
  assert.equal(await value("select count(*)::int value from hd_inventory.private_passes"),1);
  assert.equal(await value("select count(*)::int value from hd_inventory.pass_delivery_jobs"),1);
  assert.equal(await value("select test_session_id value from hd_inventory.claims where id=$1",[buyerClaim.id]),"cs_test_first");
  storedPass=(await store.myPasses(browser(1)))[0] as Record<string,unknown>;
  assert.ok(storedPass.token);
});

test("[#320 RD-02] X-1 X-2 X-5 X-6 X-11 X-12 X-13 X-24 X-25 T-34 T-35 single token, verified browser-scoped lists, QR decodes actual URL",async()=>{
  const other=await reserve(second,2);
  assert.equal(await store.process(await enqueue(rawEvent("other",other))),"fulfilled");
  // Same typed phone on a different browser is NOT proof. Forwarded pass doesn't authenticate.
  assert.deepEqual(await store.myPasses(browser(80)),[]);
  assert.deepEqual(await store.pass(String(storedPass.token)),storedPass);
  assert.equal(await store.pass("0".repeat(64)),null);
  assert.deepEqual(await store.myPasses(browser(80)),[]);
  assert.deepEqual(Object.keys(storedPass).sort(),["address","available","code","drop","pickupEnd","pickupStart","pickupWindow","restaurant","timeZone","token","unitCents","units"].sort());
  assert.equal(storedPass.units,2);assert.equal(storedPass.unitCents,2500);
  const qr=await privatePassQr("https://example.invalid",String(storedPass.token));
  const png=PNG.sync.read(Buffer.from(qr.split(",")[1],"base64"));
  assert.equal(png.width,240);
  assert.equal(jsQR(new Uint8ClampedArray(png.data),png.width,png.height)?.data,passUrl("https://example.invalid",String(storedPass.token)));
  assert.throws(()=>passUrl("https://evil.invalid/x","a".repeat(64)),/origin/);
  const auth=simulatedPhoneAuth(store,"a".repeat(40));
  const challenge=await auth.issue(phone(1),browser(80));assert.ok(challenge);
  assert.equal(await auth.verify(challenge.id,browser(81),challenge.simulatedCode),false);
  assert.equal(await auth.verify(challenge.id,browser(80),challenge.simulatedCode==="000000"?"000001":"000000"),false);
  assert.deepEqual(await store.myPasses(browser(80)),[]);
  assert.equal(await auth.verify(challenge.id,browser(80),challenge.simulatedCode),true);
  assert.equal(await auth.verify(challenge.id,browser(80),challenge.simulatedCode),false);
  assert.deepEqual(await store.myPasses(browser(80)),[storedPass]);
  await store.signout(browser(80));assert.deepEqual(await store.myPasses(browser(80)),[]);
  const again=await auth.issue(phone(1),browser(80));assert.ok(again);
  assert.equal(await auth.verify(again.id,browser(80),again.simulatedCode),true);
  await q("update hd_inventory.test_phone_sessions set expires_at=now()-interval '1 minute' where browser_hash=$1",[browser(80)]);
  assert.deepEqual(await store.myPasses(browser(80)),[]);
  await login("service_role",async()=>{
    await assert.rejects(q("select * from hd_inventory.private_passes"),/permission denied/);
    await assert.rejects(q("select hd_inventory.get_test_pass($1)",[storedPass.token]),/permission denied/);
    await assert.rejects(q("select hd_inventory.process_test_payment('evt_first')"),/permission denied/);
  });
});

test("[#320 RD-02] C-15 T-39 durable attempt leases, four failed SMS attempts, simulated email and admin alert",async()=>{
  // Keep the second job out of the way until the first delivery is exhausted.
  await q("update hd_inventory.pass_delivery_jobs set next_at=now()+interval '1 day' where claim_id<>$1",[buyerClaim.id]);
  const initial=await store.leaseDelivery();assert.ok(initial);assert.equal(initial.channel,"sms");
  assert.equal(await store.leaseDelivery(),null);
  await q("update hd_inventory.pass_delivery_jobs set lease_until=now()-interval '1 second' where claim_id=$1",[buyerClaim.id]);
  const retry=await store.leaseDelivery();assert.ok(retry);assert.equal(retry.attemptId,initial.attemptId);
  assert.equal(await store.finishDelivery(initial.attemptId,initial.leaseId,true),false);
  assert.equal(await store.finishDelivery(retry.attemptId,retry.leaseId,false),true);
  assert.equal(await store.finishDelivery(retry.attemptId,retry.leaseId,false),false);
  for(let i=0;i<3;i++){await q("update hd_inventory.pass_delivery_jobs set next_at=now() where claim_id=$1",[buyerClaim.id]);assert.equal(await simulatePassDelivery(store,"failed"),true);}
  const email=await store.leaseDelivery();assert.ok(email);assert.equal(email.channel,"email");assert.equal(email.destination,"sample@example.invalid");
  assert.equal(await store.finishDelivery(email.attemptId,email.leaseId,false),true);
  assert.equal(await value("select count(*)::int value from hd_inventory.pass_delivery_attempts where claim_id=$1",[buyerClaim.id]),5);
  assert.equal(await value("select result value from hd_inventory.pass_delivery_jobs where claim_id=$1",[buyerClaim.id]),"failed");
  assert.equal(await value("select count(*)::int value from hd_inventory.payment_incidents where incident_key=$1",["delivery:"+buyerClaim.id]),1);
  await q("update hd_inventory.pass_delivery_jobs set next_at=now() where claim_id<>$1",[buyerClaim.id]);
  assert.equal(await simulatePassDelivery(store,"delivered"),true);
});

test("[#320 RD-01] C-13 C-14 T-22 T-23 T-24 direct test history discovers payment without callback; missing evidence stays held",async()=>{
  const c=await reserve(second,3);
  await setTiming(c,date(-180000),date(120000));
  await q("select hd_inventory.attach_test_session($1,$2,null)",[c.id,"cs_test_history"]);
  const candidates=await q("select hd_inventory.test_recovery_candidates() value");
  assert.ok(candidates.rows.some(r=>(r.value as HeldClaim).id===c.id));
  const mock=async()=>Response.json({data:[rawEvent("history",c)],has_more:false});
  await recoverPaymentEvidence(env,c,"cs_test_history",store,mock as typeof fetch);
  assert.equal((await store.myPasses(browser(3))).length,1);
  const pending=await reserve(second,4);
  await assert.rejects(recoverPaymentEvidence(env,pending,"cs_test_unknown",store,(async()=>Response.json({data:[],has_more:false})) as typeof fetch),/No authoritative/);
  assert.equal(await value("select state value from hd_inventory.claims where id=$1",[pending.id]),"held");
});

test("[#320 RD-03] C-16 C-24 C-28 T-27 T-41 T-75 late payment, cancelled run, expired contradiction and orphan produce refund obligations",async()=>{
  const late=await reserve(second,5);await setTiming(late,date(-500000),date(-200000));
  assert.equal(await store.process(await enqueue(rawEvent("late",late))),"refund_pending");
  assert.equal(await value("select state value from hd_inventory.claims where id=$1",[late.id]),"refund_pending");
  assert.deepEqual(await store.myPasses(browser(5)),[]);
  const expired=await reserve(second,6);
  await q("select hd_inventory.attach_test_session($1,$2,null)",[expired.id,"cs_test_expired"]);
  await q("select hd_inventory.release_expired_test_session($1,$2)",[expired.id,"cs_test_expired"]);
  assert.equal(await store.process(await enqueue(rawEvent("expired",expired))),"refund_pending");
  assert.equal(await value("select state value from hd_inventory.claims where id=$1",[expired.id]),"expired");
  assert.equal(await store.process(await enqueue(rawEvent("orphan",{...expired,id:randomUUID()}))),"refund_pending");
  const cancelled=await reserve(first,7);
  await q("update hd_inventory.drop_runs set cancelled_at=now() where id=$1",[first]);
  assert.equal(await store.process(await enqueue(rawEvent("cancelled",cancelled))),"refund_pending");
  assert.deepEqual(await counts(first),{paid_units:0,held_units:0});
  assert.equal(await value("select count(*)::int value from hd_inventory.test_refund_obligations"),4);
});

test("[#320 RD-03] C-14 C-24 T-41 wrong amount, mismatched session and reused intent cannot create an extra pass",async()=>{
  const amount=await reserve(second,11);
  assert.equal(await store.process(await enqueue(rawEvent("wrongamount",amount,{amount_total:1}))),"refund_pending");
  assert.deepEqual(await store.myPasses(browser(11)),[]);
  const mismatch=await reserve(second,12);
  await q("select hd_inventory.attach_test_session($1,$2,null)",[mismatch.id,"cs_test_actual"]);
  assert.equal(await store.process(await enqueue(rawEvent("wrongsession",mismatch))),"refund_pending");
  assert.equal(await value("select state value from hd_inventory.claims where id=$1",[mismatch.id]),"held");
  assert.equal(await store.process(await enqueue(rawEvent("wrongintent",mismatch,{id:"cs_test_actual",payment_intent:"pi_first"}))),"incident");
  assert.deepEqual(await store.myPasses(browser(12)),[]);
  assert.equal(await value("select state value from hd_inventory.claims where id=$1",[mismatch.id]),"held");
});

test("[#320 RD-03] C-24 C-28 T-41 provider history reconciliation creates obligations and flags refund mismatch; ambiguous timing stays held",async()=>{
  const unknown=await reserve(second,10);
  // Contradictory provider precision: the deadline lies inside its reported second.
  const secondStart=Math.floor(Date.now()/1000)*1000;
  await setTiming(unknown,new Date(secondStart-300000).toISOString(),new Date(secondStart+500).toISOString());
  assert.equal(await store.process(await enqueue(rawEvent("boundary",unknown,{},secondStart/1000))),"incident");
  assert.equal(await value("select state value from hd_inventory.claims where id=$1",[unknown.id]),"held");
  const orphan=rawEvent("reconcileorphan",{...unknown,id:randomUUID()});
  const refund={id:"evt_refund_observed",livemode:false,type:"charge.refunded",data:{object:{livemode:false,payment_intent:"pi_first"}}};
  const history=async()=>Response.json({data:[orphan,refund],has_more:false});
  assert.equal(await reconcileTestPaymentPage(env,store,history as typeof fetch,Math.floor(Date.now()/1000)-3600),null);
  assert.equal(await value("select count(*)::int value from hd_inventory.test_refund_obligations where session_id='cs_test_reconcileorphan'"),1);
  assert.equal(await value("select count(*)::int value from hd_inventory.payment_incidents where incident_key='refund:evt_refund_observed:pi_first'"),1);
  // Simulate an older inconsistent ledger entry, with no pass or refund.
  await q("insert into hd_inventory.test_payments values('cs_test_lost','pi_lost',null,2500,'usd',now(),'paid')");
  assert.equal(await store.reconcile("cs_test_lost"),"refund_pending");
  assert.equal(await store.reconcile("cs_test_lost"),"refund_pending");
  assert.equal(await value("select count(*)::int value from hd_inventory.test_refund_obligations where session_id='cs_test_lost'"),1);
});

test("[#320 RD-03] C-18 C-19 C-28 T-28 T-29 T-75 final count excludes ambiguity and adjusts only once for timely payment",async()=>{
  const c=await reserve(second,8);
  const afterPickup=await reserve(second,9);
  await setTiming(c,date(-1300000),date(-850000));
  await setTiming(afterPickup,date(-1300000),date(-1000000));
  // Privileged synthetic clock fixture only: move the run window without changing an approved production offer.
  await db.exec("alter table hd_inventory.drop_runs disable trigger user");
  try{await q("update hd_inventory.drop_runs set opens_at=now()-interval '1 hour',closes_at=now()-interval '16 minutes',use_starts_at=now()+interval '1 hour',use_ends_at=now()+interval '2 hours' where id=$1",[second]);}
  finally{await db.exec("alter table hd_inventory.drop_runs enable trigger user");}
  assert.equal(await store.finalCount(second),true);
  const before=Number(await value("select current_units value from hd_inventory.test_final_counts where run_id=$1",[second]));
  assert.ok(Number(await value("select unresolved_units value from hd_inventory.test_final_counts where run_id=$1",[second]))>=2);
  assert.equal(await store.finalCount(second),false);
  const timely=rawEvent("timely",c,{},Math.floor((Date.now()-900000)/1000));
  assert.equal(await store.process(await enqueue(timely)),"fulfilled");
  assert.equal(await store.process(await enqueue({...timely,id:"evt_timely2"})),"fulfilled");
  assert.equal(await value("select current_units value from hd_inventory.test_final_counts where run_id=$1",[second]),before+1);
  assert.equal(await value("select count(*)::int value from hd_inventory.test_count_adjustments"),1);
  await db.exec("alter table hd_inventory.drop_runs disable trigger user");
  try{await q("update hd_inventory.drop_runs set opens_at=now()-interval '3 hours',closes_at=now()-interval '2 hours',use_starts_at=now()-interval '1 hour',use_ends_at=now()-interval '1 minute' where id=$1",[second]);}
  finally{await db.exec("alter table hd_inventory.drop_runs enable trigger user");}
  assert.equal(await store.process(await enqueue(rawEvent("afterpickup",afterPickup,{},Math.floor((Date.now()-1100000)/1000)))),"refund_pending");
  assert.deepEqual(await store.myPasses(browser(9)),[]);
});
