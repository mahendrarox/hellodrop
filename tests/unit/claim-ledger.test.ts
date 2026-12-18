import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const first=readFileSync("db/candidates/001_inventory.sql","utf8");
const second=readFileSync("db/candidates/002_claim_ledger.sql","utf8");
const third=readFileSync("db/candidates/003_private_pass.sql","utf8");
const q=<T=Record<string,unknown>>(s:string,p:unknown[]=[])=>db.query<T>(s,p);
const chef=randomUUID(), founder=randomUUID(), chefSession=randomUUID(), founderSession=randomUUID();
type Run={id:string;offer_version:string;area_id:string};
type Claim={id:string;run_id:string;offer_version:string;status:string;units:number;amount_cents:number;hold_expires_at:string;session_ref:string|null};
let next=0;
const phone=(i:number)=>"+1214555"+String(i).padStart(4,"0");
const hold=async(r:Run,p:string,b:string,n=1)=> (await q<Claim>("select * from hd_inventory.take_hold($1,$2,$3,$4,$5)",[r.id,r.offer_version,p,b,n])).rows[0];
const session=(c:Claim)=>"cs_test_"+c.id.replaceAll("-","");
const payment=(c:Claim)=>"pi_"+c.id.replaceAll("-","");
const bind=async(c:Claim)=> (await q<Claim>("select * from hd_inventory.bind_checkout_session($1,$2,$3,$4,$5)",[c.id,c.run_id,c.offer_version,session(c),c.amount_cents])).rows[0];
const providerTimes=new Map<string,Date>();
function completionTime(c:Claim,time?:Date){
  const completed=time??providerTimes.get(c.id)??new Date();
  if(!providerTimes.has(c.id))providerTimes.set(c.id,completed);
  return completed;
}
const resolve=async(c:Claim,state:"paid"|"expired",time?:Date)=> (await q<Claim>("select * from hd_inventory.resolve_checkout($1,$2,$3,$4,$5,$6,$7,$8)",[
  c.id,c.run_id,c.offer_version,session(c),c.amount_cents,state,state==="paid"?payment(c):null,state==="paid"?completionTime(c,time):null])).rows[0];
const count=async(r:Run)=> (await q<{held_units:number;paid_units:number;first_sold_out_at:Date|null}>("select held_units,paid_units,first_sold_out_at from hd_inventory.drop_runs where id=$1",[r.id])).rows[0];
async function fresh(quantity=5,cap=4):Promise<Run>{
  const n=++next;
  const r=(await q<Run>(`with d as (insert into hd_inventory.drops(restaurant_id,slug,dish_key,status)
      select id,$1,'biryani','active' from hd_inventory.restaurants returning id)
    insert into hd_inventory.drop_runs(drop_id,run_number,name,description,includes,allergens,price_cents,
      quantity,max_units_per_phone,opens_at,closes_at,use_starts_at,use_ends_at,use_window_text,prep_lead_minutes,video_url,poster_url)
    select id,1,'Family Biryani','Rice',array['tray'],array['milk'],2400,$2,$3,clock_timestamp()+interval '400 milliseconds',
     now()+interval '1 hour',now()+interval '2 hours',now()+interval '3 hours','Pickup',15,'clip','poster' from d
    returning id,offer_version`,["test-drop-"+n,quantity,cap])).rows[0];
  r.area_id=(await q<{id:string}>("select id from hd_inventory.areas")).rows[0].id;
  for(const [gate,s] of [["restaurant",chefSession],["founder",founderSession]]){
    const t=(await q<{token:string}>("select hd_inventory.issue_gate_ticket($1,$2,$3,$4) token",[s,r.id,r.offer_version,gate])).rows[0].token;
    await q("select hd_inventory.decide_offer($1,$2,$3,$4)",[t,r.id,r.offer_version,gate]);
  }
  await sleep(430);
  return r;
}
before(async()=>{
  await db.exec("create role anon;create role authenticated;create role service_role bypassrls;begin;"+first+second+third+"commit;");
  await db.exec(`insert into hd_inventory.areas(slug,name,time_zone) values('north','North','America/Chicago');
    insert into hd_inventory.cuisines(slug,label) values('indian','Indian');
    insert into hd_inventory.restaurants(area_id,cuisine_id,slug,name,address,status,terms_accepted_at)
      select a.id,c.id,'seller','Seller','Synthetic','active',now() from hd_inventory.areas a cross join hd_inventory.cuisines c;
    insert into hd_inventory.approval_authorities(principal_id,gate,restaurant_id,expires_at)
      select '${chef}','restaurant',id,now()+interval '1 hour' from hd_inventory.restaurants;
    insert into hd_inventory.approval_authorities(principal_id,gate,expires_at) values('${founder}','founder',now()+interval '1 hour');
    select hd_inventory.record_verified_gate_session('${chefSession}','${chef}',now()+interval '1 hour');
    select hd_inventory.record_verified_gate_session('${founderSession}','${founder}',now()+interval '1 hour');`);
});
after(()=>db.close());

test("[#319 RD-01] disabled default, pause scopes, exact price and phone limits",async()=>{
  const r=await fresh(10,4),b=randomUUID();
  await assert.rejects(hold(r,phone(1),b),/disabled or paused/);
  await q("update hd_inventory.checkout_settings set test_checkout_enabled=true");
  await q("insert into hd_inventory.checkout_area_pauses values($1)",[r.area_id]);
  await assert.rejects(hold(r,phone(1),b),/disabled or paused/);
  await q("delete from hd_inventory.checkout_area_pauses");
  await q("insert into hd_inventory.checkout_run_pauses values($1)",[r.id]);
  await assert.rejects(hold(r,phone(1),b),/disabled or paused/);
  await q("delete from hd_inventory.checkout_run_pauses");
  await assert.rejects(hold(r,"invalid",b),/Invalid checkout input/);
  await assert.rejects(hold(r,phone(1),b,5),/Invalid checkout input/);
  await assert.rejects(hold({...r,offer_version:randomUUID()},phone(1),b),/Offer changed/);
  const c=await hold(r,phone(1),b,2);
  assert.equal(c.amount_cents,4800);
  await resolve(c,"paid");
  await assert.rejects(hold(r,phone(1),randomUUID(),3),/Phone limit/);
  const d=await hold(r,phone(1),randomUUID(),2); await resolve(d,"paid");
  assert.equal((await count(r)).paid_units,4);
  await assert.rejects(hold(r,phone(1),randomUUID()),/Phone limit/);
  assert.equal((await q("select phone_verified_at from hd_inventory.customers where phone=$1",[phone(1)])).rows[0].phone_verified_at,null);
});
test("[#319 RD-02] [#296 RD-02] 50 attempted holds, five winners, authenticated browser retry and immutable counters",async()=>{
  const r=await fresh();
  const results=await Promise.allSettled(Array.from({length:50},(_,i)=>hold(r,phone(100+i),randomUUID())));
  const wins=results.flatMap(x=>x.status==="fulfilled"?[x.value]:[]);
  assert.equal(wins.length,5);
  for(const x of results)if(x.status==="rejected")assert.match(x.reason.message,/Insufficient inventory/);
  assert.equal((await count(r)).held_units,5);
  assert.equal((await count(r)).first_sold_out_at,null);
  await assert.rejects(q("update hd_inventory.drop_runs set held_units=0 where id=$1",[r.id]),/Counters must match/);
  await resolve(wins[0],"expired");
  assert.equal((await count(r)).held_units,4);
  const b=randomUUID(),c=await hold(r,phone(190),b);
  assert.equal((await hold(r,phone(190),b)).id,c.id);
  await assert.rejects(hold(r,phone(190),randomUUID()),/another browser/);
  await assert.rejects(hold(r,phone(190),b,2),/different quantity/);
  for(const paid of [...wins.slice(1),c]){await resolve(paid,"paid");await resolve(paid,"paid");}
  const totals=await count(r);
  assert.equal(totals.held_units,0);assert.equal(totals.paid_units,5);assert.ok(totals.first_sold_out_at);
  assert.equal((await q("select count(*)::int n from hd_inventory.claims where run_id=$1 and pass_token is not null",[r.id])).rows[0].n,5);
});
test("[#319 RD-01] three successful holds per browser and per phone across runs",async()=>{
  const r=await fresh(20), b=randomUUID();
  for(let i=0;i<3;i++) await resolve(await hold(r,phone(201+i),b),"expired");
  await assert.rejects(hold(r,phone(205),b),/rate limit/);
  for(let i=0;i<3;i++) await resolve(await hold(r,phone(206),randomUUID()),"expired");
  await assert.rejects(hold(r,phone(206),randomUUID()),/rate limit/);
});
test("[#319 RD-03] one session binding; unbound paid webhook, replay and cancellation",async()=>{
  const r=await fresh(10),c=await hold(r,phone(301),randomUUID(),2);
  assert.equal(c.session_ref,null);
  await assert.rejects(q("select * from hd_inventory.bind_checkout_session($1,$2,$3,$4,$5)",[c.id,r.id,r.offer_version,session(c),1]),/binding mismatch/);
  await bind(c);await bind(c);
  await assert.rejects(q("select * from hd_inventory.bind_checkout_session($1,$2,$3,$4,$5)",[c.id,r.id,r.offer_version,"cs_test_wrong",c.amount_cents]),/binding mismatch/);
  // No locally persisted session yet; webhook can bind and fulfill atomically.
  const d=await hold(r,phone(302),randomUUID());
  await resolve(d,"paid"); assert.equal((await count(r)).paid_units,1);
  await q("update hd_inventory.drop_runs set cancelled_at=clock_timestamp() where id=$1",[r.id]);
  await assert.rejects(hold(r,phone(303),randomUUID()),/Run not open/);
  assert.equal((await resolve(c,"paid")).status,"refund_pending");
  assert.equal((await count(r)).held_units,0);
  const row=(await q("select pass_token,refund_reason from hd_inventory.claims where id=$1",[c.id])).rows[0];
  assert.equal(row.pass_token,null);assert.equal(row.refund_reason,"run_cancelled");
});
test("[#296 RD-02] [#319 RD-03] private ledger and no phone/session/pass data to untrusted roles",async()=>{
  for(const role of ["anon","authenticated","service_role"]){
    await q("set role "+role);
    try{
      await assert.rejects(q("select * from hd_inventory.claims"),/permission denied/);
      await assert.rejects(q("select * from hd_inventory.customers"),/permission denied/);
      await assert.rejects(q("select * from hd_inventory.checkout_work()"),/permission denied/);
    }finally{await q("reset role")}
  }
});

import { createHmac } from "node:crypto";
import { createCheckoutStore } from "../../lib/commerce/checkout-store";
import { createTestStripe } from "../../lib/commerce/stripe-test";
import { createCheckoutService } from "../../lib/commerce/checkout-service";
const webSecret="whsec_"+"synthetic-local-only";
const env={HELLODROP_ENV:"staging",STRIPE_SECRET_KEY:"sk_test_"+"synthetic",HELLODROP_ENABLE_TEST_CHECKOUT:"true",HELLODROP_CHECKOUT_ORIGIN:"https://staging.example.invalid"};
function sign(raw:Buffer,at=Date.now()){
  const ts=Math.floor(at/1000);
  return "t="+ts+",v1="+createHmac("sha256",webSecret).update(ts+".").update(raw).digest("hex");
}
function event(s:Record<string,unknown>,type="checkout.session.completed",at=Date.now()){
  return {object:"event",id:"evt_test_"+randomUUID().replaceAll("-",""),type,livemode:false,created:Math.floor(at/1000),data:{object:s}};
}
function fakeStripe(){
  const sessions=new Map<string,Record<string,unknown>>();
  const events:Record<string,unknown>[]=[];
  let creates=0,down=false;
  const fake:typeof fetch=async(input,init)=>{
    assert.ok(String(input).startsWith("https://api.stripe.com/v1/"));
    if(down)throw new Error("Synthetic provider outage");
    const u=new URL(String(input)), headers=new Headers(init?.headers);
    assert.equal(headers.get("Authorization"),"Bearer "+env.STRIPE_SECRET_KEY);
    let result:unknown;
    if(u.pathname==="/v1/checkout/sessions"&&init?.method==="POST"){
      const p=init.body as URLSearchParams, key=headers.get("Idempotency-Key")!;
      assert.equal(p.get("client_reference_id"),key);
      assert.equal(p.get("metadata[hellodrop_claim_id]"),key);
      assert.equal(p.get("payment_method_types[0]"),"card");
      assert.equal(p.get("line_items[0][price_data][currency]"),"usd");
      assert.equal(p.get("success_url"),"https://staging.example.invalid/checkout/result");
      assert.equal(p.has("metadata[phone]"),false);
      if(!sessions.has(key)){
        creates++;
        const sid="cs_test_"+key.replaceAll("-","");
        sessions.set(key,{object:"checkout.session",id:sid,livemode:false,mode:"payment",currency:"usd",status:"open",
          payment_status:"unpaid",payment_intent:null,client_reference_id:key,amount_total:Number(p.get("line_items[0][quantity]"))*Number(p.get("line_items[0][price_data][unit_amount]")),
          metadata:{hellodrop_claim_id:key,hellodrop_run_id:p.get("metadata[hellodrop_run_id]"),hellodrop_offer_version:p.get("metadata[hellodrop_offer_version]")},
          url:"https://checkout.stripe.com/c/pay/"+sid});
      }
      result=sessions.get(key);
    }else if(u.pathname==="/v1/events"){
      result={data:events,has_more:false};
    }else{
      const sid=u.pathname.split("/")[4], s=[...sessions.values()].find(x=>x.id===sid);
      assert.ok(s);
      if(u.pathname.endsWith("/expire")){
        assert.equal(s.status,"open");s.status="expired";s.url=null;
      }
      result=s;
    }
    return new Response(JSON.stringify(result),{status:200});
  };
  return {
    adapter:createTestStripe(env,fake),sessions,events,
    get creates(){return creates},set down(value:boolean){down=value}
  };
}
async function due(c:Claim){
  // Synthetic DB fixture scheduling only; not a public operation.
  await q("update hd_inventory.claims set next_check_at=clock_timestamp() where id=$1",[c.id]);
}
function makePaid(p:ReturnType<typeof fakeStripe>,c:Claim){
  const s=p.sessions.get(c.id)!;
  s.status="complete";s.payment_status="paid";s.payment_intent=payment(c);s.url=null;
  const e=event(s);p.events.push(e);return Buffer.from(JSON.stringify(e));
}
test("[#319 RD-01] Stripe adapter fails closed for production/live or disabled mode",()=>{
  assert.throws(()=>createTestStripe({...env,HELLODROP_ENV:"production",STRIPE_SECRET_KEY:"sk_live_"+"synthetic"}),/disabled/);
  assert.throws(()=>createTestStripe({...env,STRIPE_SECRET_KEY:"sk_live_"+"synthetic"}),/LIVE Stripe/);
  assert.throws(()=>createTestStripe({...env,HELLODROP_ENABLE_TEST_CHECKOUT:"false"}),/disabled/);
});
test("[#319 RD-03] Stripe create interruption, restart idempotency, signed payment and invalid signatures",async()=>{
  const r=await fresh(10),p=fakeStripe(),store=createCheckoutStore(q);
  let first=true;
  const service=createCheckoutService({...store,async bind(b){if(first){first=false;throw new Error("Synthetic DB crash")}return store.bind(b)}},p.adapter);
  const browserId=randomUUID(),input={runId:r.id,offerVersion:r.offer_version,phone:"(214) 555-0401",browserId,units:2};
  await assert.rejects(service.start(input),/Synthetic DB crash/);
  const c=(await q<Claim>("select id,run_id,offer_version,status,units,amount_cents,hold_expires_at,session_ref from hd_inventory.claims where run_id=$1",[r.id])).rows[0];
  assert.equal(c.session_ref,null);assert.equal(p.creates,1);
  assert.equal((await service.start(input)).state,"checkout");
  assert.equal(p.creates,1);
  await assert.rejects(service.start({...input,browserId:randomUUID()}),/another browser/);
  const raw=makePaid(p,c),signature=sign(raw);
  await assert.rejects(service.notice(raw,signature+"x",webSecret),/Invalid Stripe signature/);
  await assert.rejects(service.notice(raw,sign(raw,Date.now()-600_000),webSecret),/Stale Stripe signature/);
  await assert.rejects(service.notice(Buffer.concat([raw,Buffer.from(" ")]),signature,webSecret),/Invalid Stripe signature/);
  // Webhook failure must propagate (route returns non-2xx), not ACK and drop.
  const fail=createCheckoutService({...store,async resolve(){throw new Error("Synthetic DB unavailable")}},p.adapter);
  await assert.rejects(fail.notice(raw,signature,webSecret),/Synthetic DB unavailable/);
  await service.notice(raw,signature,webSecret);await service.notice(raw,signature,webSecret);
  assert.equal((await count(r)).paid_units,2);assert.equal((await count(r)).held_units,0);
  const row=(await q("select provider_completed_at,pass_token,pass_code from hd_inventory.claims where id=$1",[c.id])).rows[0];
  assert.ok(row.pass_token);assert.ok(row.pass_code);assert.ok(row.provider_completed_at);
});
test("[#319 RD-03] expired timer plus outage retains hold; confirmed termination releases; paid direct check wins",async()=>{
  const r=await fresh(),p=fakeStripe(),store=createCheckoutStore(q);
  let clock=Date.now();
  const service=createCheckoutService(store,p.adapter,()=>clock);
  const c=await hold(r,phone(402),randomUUID());
  const s=await p.adapter.create({...c,unit_amount_cents:2400,title:"Family Biryani",created_at:new Date(),cancelled:false,payment_ref:null,status:"held"});
  await store.bind(s.binding);await due(c);
  clock=new Date(c.hold_expires_at).getTime()+1000;
  p.down=true;assert.ok((await service.runDue()).errors.length);assert.equal((await count(r)).held_units,1);
  p.down=false;await due(c);await service.runDue();assert.equal((await count(r)).held_units,0);
  const d=await hold(r,phone(403),randomUUID());
  const ds=await p.adapter.create({...d,unit_amount_cents:2400,title:"Family Biryani",created_at:new Date(),cancelled:false,payment_ref:null,status:"held"});
  await store.bind(ds.binding);makePaid(p,d);
  clock=new Date(d.hold_expires_at).getTime()+1000;
  await due(d);await service.runDue();
  assert.equal((await count(r)).paid_units,1);assert.equal((await count(r)).held_units,0);
});

test("[#319 RD-03] background recovery after browser loss; session metadata tampering and stale expiry refused",async()=>{
  const r=await fresh(10),p=fakeStripe(),store=createCheckoutStore(q);
  const c=await hold(r,phone(404),randomUUID(),2);
  // The server crashed after Stripe created the session but before storing it.
  await p.adapter.create({...c,unit_amount_cents:2400,title:"Family Biryani",created_at:new Date(),cancelled:false,payment_ref:null,status:"held"});
  const raw=makePaid(p,c);
  const service=createCheckoutService(store,p.adapter);
  const bad=JSON.parse(raw.toString());
  bad.data.object.amount_total=1;
  const badRaw=Buffer.from(JSON.stringify(bad));
  await assert.rejects(service.notice(badRaw,sign(badRaw),webSecret),/binding mismatch/);
  const live=JSON.parse(raw.toString());live.livemode=true;
  const liveRaw=Buffer.from(JSON.stringify(live));
  await assert.rejects(service.notice(liveRaw,sign(liveRaw),webSecret),/Unexpected Stripe event/);
  // No browser or return page invokes this; the due worker binds and resolves.
  await due(c);await service.runDue();
  assert.equal(p.creates,1);
  assert.equal((await count(r)).paid_units,2);
  const stale={...p.sessions.get(c.id),status:"expired",payment_status:"unpaid",payment_intent:null};
  const staleRaw=Buffer.from(JSON.stringify(event(stale,"checkout.session.expired")));
  await assert.rejects(service.notice(staleRaw,sign(staleRaw),webSecret),/expiry not yet confirmed/);
  assert.equal((await count(r)).paid_units,2);
  const audit=(await q("select action,before_data,after_data from hd_inventory.audit where target=$1 order by created_at",[c.id])).rows;
  assert.deepEqual(audit.map(a=>a.action),["claim_held","checkout_session_bound","claim_paid"]);
  assert.doesNotMatch(JSON.stringify(audit),/pass_token|pass_code|phone|browser_id|session_ref/);
});

test("[#319 RD-03] provider-confirmed late payment queues full refund without publishing a pass",async()=>{
  const r=await fresh(),c=await hold(r,phone(405),randomUUID());
  // In a disposable fixture only, shorten the local deadline to exercise time
  // passage without waiting five minutes; the reviewed mutation API cannot
  // modify a deadline. Never use this switch with hosted data.
  await db.exec("begin; alter table hd_inventory.claims disable trigger guard_claim;");
  try{
    await q("update hd_inventory.claims set hold_expires_at=created_at+interval '1 millisecond' where id=$1",[c.id]);
    await db.exec("alter table hd_inventory.claims enable trigger guard_claim;commit;");
  }catch(e){await db.exec("rollback;");throw e}
  await sleep(10);
  const late=await resolve(c,"paid");
  assert.equal(late.status,"refund_pending");
  const row=(await q("select refund_reason,amount_cents,pass_token,capacity_committed from hd_inventory.claims where id=$1",[c.id])).rows[0];
  assert.equal(row.refund_reason,"paid_after_hold");assert.equal(row.amount_cents,2400);
  assert.equal(row.pass_token,null);assert.equal(row.capacity_committed,false);
  assert.equal((await count(r)).held_units,0);assert.equal((await count(r)).paid_units,0);
});
test("[#296 RD-02] [#319 RD-03] synthetic narrow grants keep buyer and provider mutations separate",async()=>{
  const r=await fresh();
  await db.exec(`create role buyer_test;create role provider_test;
    grant usage on schema hd_inventory to buyer_test,provider_test;
    grant execute on function hd_inventory.take_hold(uuid,uuid,text,uuid,int) to buyer_test;
    grant execute on function hd_inventory.bind_checkout_session(uuid,uuid,uuid,text,int) to provider_test;
    grant execute on function hd_inventory.resolve_checkout(uuid,uuid,uuid,text,int,text,text,timestamptz) to provider_test;`);
  let c:Claim;
  await q("set role buyer_test");
  try{
    c=await hold(r,phone(406),randomUUID());
    await assert.rejects(bind(c),/permission denied/);
    await assert.rejects(q("select * from hd_inventory.claims"),/permission denied/);
    await assert.rejects(q("update hd_inventory.drop_runs set held_units=0"),/permission denied/);
  }finally{await q("reset role")}
  await q("set role provider_test");
  try{
    await assert.rejects(hold(r,phone(407),randomUUID()),/permission denied/);
    await bind(c!);assert.equal((await resolve(c!,"paid")).status,"paid");
    await assert.rejects(q("select * from hd_inventory.customers"),/permission denied/);
  }finally{await q("reset role")}
});

import {createMockPassAuth,createPassStore,createPrivatePassHandler,passQr,passUrl,simulatePassDelivery} from "../../lib/commerce/private-pass";
import {randomBytes} from "node:crypto";
const origin="https://staging.example.invalid";
const passes=createPassStore(q);
async function credential(c:Claim){
  return (await q<{pass_token:string|null;pass_code:string|null}>("select pass_token,pass_code from hd_inventory.claims where id=$1",[c.id])).rows[0];
}

test("[#320 RD-01] [#320 RD-02] one private pass and outbox on paid webhook replay; immutable purchase terms",async()=>{
  const r=await fresh(),browser=randomUUID(),c=await hold(r,phone(800),browser,2);
  assert.equal((await credential(c)).pass_token,null);
  assert.equal((await passes.list(browser)).length,0);
  await resolve(c,"paid");
  const key=(await credential(c)).pass_token!;
  assert.match(key,/^[0-9a-f]{64}$/);
  await resolve(c,"paid");
  await resolve(c,"expired"); // stale terminal notice cannot undo confirmed money
  assert.equal((await credential(c)).pass_token,key);
  assert.equal((await q("select count(*)::int n from hd_inventory.pass_delivery where claim_id=$1",[c.id])).rows[0].n,1);
  await q("update hd_inventory.restaurants set name='New Name',address='New Address'");
  const pass=await passes.read(key);
  assert.equal(pass?.restaurant_name,"Seller");
  assert.equal(pass?.address,"Synthetic");
  assert.equal(pass?.drop_name,"Family Biryani");
  assert.equal(pass?.units,2);assert.equal(pass?.amount_cents,4800);
  assert.equal(pass?.state,"paid");
  assert.deepEqual(Object.keys(pass!).sort(),["address","amount_cents","drop_name","drop_slug","pass_code","pickup_end","pickup_start","restaurant_name","state","time_zone","units"].sort());
  await assert.rejects(q("update hd_inventory.pass_terms set address='tampered' where claim_id=$1",[c.id]),/Immutable pass terms/);
  const handler=createPrivatePassHandler(passes,origin);
  const response=await handler(key),html=await response.text();
  assert.equal(response.status,200);
  assert.match(html,/Already paid. Show this pass at the counter/);
  assert.match(html,/data:image\/png;base64,/);
  assert.match(html,/Restaurant pickup/);
  assert.match(html,/data-testid="logo-lockup"/);
  assert.doesNotMatch(html,new RegExp(phone(800).replace("+","\\+")));
  assert.ok(!html.includes(c.id)&&!html.includes(session(c))&&!html.includes(key));
  assert.equal(response.headers.get("referrer-policy"),"no-referrer");
  assert.match(response.headers.get("cache-control")!,/no-store/);
  assert.equal((await handler(randomBytes(32).toString("hex"))).status,404);
  assert.equal((await handler("invalid")).status,404);
  assert.equal((await passes.list(browser)).length,1);
  await q("update hd_inventory.checkout_settings set claims_paused=true");
  assert.equal((await handler(key)).status,200);
  await q("update hd_inventory.checkout_settings set claims_paused=false");
  assert.equal((await passes.list(randomUUID(),key)).length,0);
  await q("update hd_inventory.restaurants set name='Seller',address='Synthetic'");
  await q("update hd_inventory.drop_runs set cancelled_at=clock_timestamp() where id=$1",[r.id]);
  const cancelled=await passes.read(key);
  assert.equal(cancelled?.state,"cancelled");assert.equal(cancelled?.pass_code,null);
  assert.doesNotMatch(await (await handler(key)).text(),/data:image\/png/);
});
test("[#320 RD-02] QR uses existing DealsPro ticket URL shape and generates actual PNG, not third-party API",async()=>{
  const key=randomBytes(32).toString("hex");
  assert.equal(passUrl(origin,key),origin+"/ticket/"+key);
  assert.throws(()=>passUrl("http://example.invalid",key),/canonical/);
  assert.throws(()=>passUrl(origin,"other"),/token/);
  const data=Buffer.from((await passQr(origin,key)).split(",")[1],"base64");
  assert.equal(data.subarray(0,8).toString("hex"),"89504e470d0a1a0a");
  assert.equal(data.readUInt32BE(16),240);assert.equal(data.readUInt32BE(20),240);
});
test("[#320 RD-02] typed phone and forwarded pass are not sign in; OTP browser-bound, replay-safe and sign-out",async()=>{
  const r=await fresh(),b1=randomUUID(),b2=randomUUID(),b3=randomUUID(),p=phone(801);
  const c=await hold(r,p,b1);await resolve(c,"paid");const key=(await credential(c)).pass_token!;
  assert.equal((await passes.list(b2,key)).length,0);
  const outbox=new Map<string,{phone:string;code:string}>(),auth=createMockPassAuth(passes,randomBytes(32),outbox);
  const id=await auth.begin(b2,p),code=outbox.get(id)!.code;
  assert.equal((await passes.list(b2)).length,0);
  assert.equal(await auth.verify(id,b3,code),null);
  assert.equal(await auth.verify(id,b2,code==="000000"?"000001":"000000"),null);
  const session=await auth.verify(id,b2,code);
  assert.ok(session);
  assert.equal(await auth.verify(id,b2,code),null);
  assert.equal((await passes.list(b2,session!))[0].token,key);
  assert.equal((await passes.list(b3,session!)).length,0);
  assert.equal((await passes.list(b2,key)).length,0);
  await passes.signOut(b2,session!);
  assert.equal((await passes.list(b2,session!)).length,0);
  const id2=await auth.begin(b2,p),right=outbox.get(id2)!.code,wrong=right==="000000"?"000001":"000000";
  for(let i=0;i<5;i++)assert.equal(await auth.verify(id2,b2,wrong),null);
  assert.equal(await auth.verify(id2,b2,right),null);
  const id3=await auth.begin(b2,p);await q("update hd_inventory.pass_otp_challenges set expires_at=now()-interval '1 second' where id=$1",[id3]);
  assert.equal(await auth.verify(id3,b2,outbox.get(id3)!.code),null);
  await assert.rejects(auth.begin(b3,p),/OTP rate limit/);
  assert.equal((await passes.list(b1)).length,1);
});
test("[#320 RD-02] durable simulated delivery attempts, lease replay, three SMS tries, email fallback and alert",async()=>{
  // Retire unrelated test fixtures, not customer-facing operations.
  await q("update hd_inventory.pass_delivery set state='sent' where state='pending'");
  const r=await fresh(),c=await hold(r,phone(802),randomUUID());await resolve(c,"paid");
  const first=await passes.leaseDelivery();assert.ok(first);assert.equal(first.channel,"sms");
  assert.equal(await passes.leaseDelivery(),null);
  await q("update hd_inventory.pass_delivery_attempts set lease_until=now()-interval '1 second' where id=$1",[first.attempt_id]);
  const retry=await passes.leaseDelivery();assert.equal(retry?.attempt_id,first.attempt_id);
  await passes.finishDelivery(first.attempt_id,"simulated_failed");
  await passes.finishDelivery(first.attempt_id,"simulated_sent"); // completion replay cannot rewrite history
  for(const expected of ["sms","sms","email"]){
    await q("update hd_inventory.pass_delivery set next_at=now() where claim_id=$1",[c.id]);
    const attempt=await simulatePassDelivery(passes,origin,"unavailable");
    assert.equal(attempt?.channel,expected);
    assert.equal(attempt?.url,passUrl(origin,(await credential(c)).pass_token!));
  }
  assert.equal((await q("select state from hd_inventory.pass_delivery where claim_id=$1",[c.id])).rows[0].state,"alert");
  assert.equal((await q("select count(*)::int n from hd_inventory.pass_delivery_attempts where claim_id=$1",[c.id])).rows[0].n,4);
  assert.equal(await passes.leaseDelivery(),null);
});
test("[#320 RD-03] final-count late payment recorded exactly once; cannot issue pass until acceptance or refund",async()=>{
  const r=await fresh(),c=await hold(r,phone(803),randomUUID(),2),d=await hold(r,phone(804),randomUUID());
  await q("update hd_inventory.drop_runs set final_count_sent_at=clock_timestamp() where id=$1",[r.id]);
  const at=new Date();await resolve(c,"paid",at);await resolve(c,"paid",at);await resolve(c,"expired");
  assert.equal((await credential(c)).pass_token,null);
  assert.equal((await q("select count(*)::int n from hd_inventory.late_paid_review where claim_id=$1",[c.id])).rows[0].n,1);
  assert.equal((await count(r)).held_units,3);
  await assert.rejects(q("select * from hd_inventory.resolve_late_paid($1,true,'')",[c.id]),/Review proof required/);
  await q("select * from hd_inventory.resolve_late_paid($1,true,'synthetic restaurant phone confirmation')",[c.id]);
  const key=(await credential(c)).pass_token!;assert.ok(key);
  await q("select * from hd_inventory.resolve_late_paid($1,false,'duplicate review')",[c.id]);
  assert.equal((await credential(c)).pass_token,key);
  await resolve(d,"paid");
  await q("select * from hd_inventory.resolve_late_paid($1,false,'restaurant cannot fulfil')",[d.id]);
  assert.equal((await credential(d)).pass_token,null);
  assert.equal((await count(r)).held_units,0);assert.equal((await count(r)).paid_units,2);
  assert.equal((await q("select status from hd_inventory.claims where id=$1",[d.id])).rows[0].status,"refund_pending");
});
test("[#320 RD-03] conflicting paid evidence after terminal expiry becomes a refund obligation, not lost stock",async()=>{
  const r=await fresh(),c=await hold(r,phone(805),randomUUID());
  await resolve(c,"expired");assert.equal((await count(r)).held_units,0);
  assert.equal((await resolve(c,"paid")).status,"refund_pending");
  assert.equal((await credential(c)).pass_token,null);
  assert.equal((await count(r)).paid_units,0);
  assert.equal((await q("select refund_reason from hd_inventory.claims where id=$1",[c.id])).rows[0].refund_reason,"paid_after_confirmed_expiry");
});
test("[#320 RD-02] pass, OTP, and delivery tables and commands deny all public runtime roles",async()=>{
  for(const role of ["anon","authenticated","service_role"]){
    await q("set role "+role);
    try{
      for(const table of ["pass_terms","pass_browser_sessions","pass_otp_challenges","pass_delivery","pass_delivery_attempts","late_paid_review"])
        await assert.rejects(q("select * from hd_inventory."+table),/permission denied/);
      await assert.rejects(q("select * from hd_inventory.read_private_pass($1)",[randomBytes(32).toString("hex")]),/permission denied/);
      await assert.rejects(q("select * from hd_inventory.list_private_passes($1)",[randomUUID()]),/permission denied/);
    }finally{await q("reset role")}
  }
});
