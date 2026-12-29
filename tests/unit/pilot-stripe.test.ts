import {test} from "node:test";
import assert from "node:assert/strict";
import {createHmac,randomBytes} from "node:crypto";
import {acceptPayment,initial,run,type Store,type Actor,type Input} from "../../lib/pilot/run";
import {gateway,ready,sweep} from "../../lib/pilot/stripe";
import {POST} from "../../app/api/pilot-stripe/route";
import {simulation} from "../../lib/simulation/config";

const env={HELLODROP_ENV:"staging",HELLODROP_ALLOW_SMS:"false",LIVE_PAYMENTS:"off",HD_PILOT:"1",
  HD_STRIPE_TEST:"1",STRIPE_SECRET_KEY:"sk_test_"+"mock",HD_TEST_WEBHOOK:"whsec_"+randomBytes(20).toString("hex"),
  HELLODROP_PRODUCTION_SUPABASE_REF:"productionref",HELLODROP_STAGING_SUPABASE_REF:"stagingref",
  NEXT_PUBLIC_SUPABASE_URL:"https://stagingref.supabase.co",NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:"fixture",
  VERCEL_ENV:"preview",HELLODROP_STAGING:"1",
  HD_REHEARSAL_KEY:"a".repeat(64),HD_PILOT_SERVER:"b".repeat(64)};
async function setup(start=1800000000000){
  let state={batch:initial(),revision:0},now=start;
  const db:Store={
    async load(){return structuredClone(state);},
    async save(batch,revision){
      if(revision!==state.revision)return false;
      state=structuredClone({batch,revision:revision+1});return true;
    }
  };
  const send=(role:Actor["role"],action:string,args:Partial<Input>={})=>
    run(db,{role,buyer:"a",stripe:true},{action,version:state.batch.version,...args},()=>now);
  await send("studio","draft",{quantity:25});
  await send("restaurant","confirm");await send("studio","publish");
  await send("studio","approve",{id:"maya"});
  await send("customer","visit",{creator:"maya",ticket:now+".proof"});
  await send("customer","hold",{units:2,phone:"2025550100"});
  const id=state.batch.orders[0].id;
  const session={id:"cs_test_Example",client_reference_id:id,metadata:{claim_id:id,attributed_creator_id:"maya",
    fee_new:"150",fee_repeat:"75",attribution_source:"dfw",visit_id:"proof"},object:"checkout.session",
    amount_total:6400,mode:"payment",currency:"usd",livemode:false,payment_intent:"pi_Test",
    status:"open",payment_status:"unpaid",url:"https://checkout.stripe.com/c/pay/cs_test_Example"};
  const receipt={object:"refund",id:"re_Test",payment_intent:"pi_Test",amount:6400,currency:"usd",status:"succeeded"};
  const keys:string[]=[];
  const history:unknown[]=[];
  function completion(at=now){
    session.status="complete";session.payment_status="paid";
    return {type:"checkout.session.completed",api_version:"2025-03-31.basil",livemode:false,id:"evt_Test",
      created:Math.floor(at/1000),data:{object:{...session}}};
  }
  const api=gateway(db,env,async(url,opts)=>{
    const path=new URL(String(url));
    assert.equal(path.origin,"https://api.stripe.com");
    if(path.pathname==="/v1/events"){
      assert.equal(new Headers(opts?.headers).get("Stripe-Version"),"2025-03-31.basil");
      assert.equal(opts?.redirect,"error");
      assert.equal(opts?.cache,"no-store");
      const cursor=path.searchParams.get("starting_after");
      if(!cursor)return Response.json({data:[{id:"evt_elsewhere",data:{object:{id:"cs_test_Else"}}}],has_more:true});
      assert.equal(cursor,"evt_elsewhere");
      return Response.json({data:history,has_more:false});
    }
    const key=new Headers(opts?.headers).get("Idempotency-Key");
    if(path.pathname==="/v1/refunds/re_Test")return Response.json(receipt);
    if(path.pathname==="/v1/refunds"){
      assert.ok(key?.startsWith("hd-refund-"+id));keys.push(key!);
      assert.equal((opts?.body as URLSearchParams).get("amount"),"6400");
      return Response.json(receipt);
    }
    if(path.pathname==="/v1/checkout/sessions"){
      assert.equal(key,id);
      const form=opts?.body as URLSearchParams;
      assert.equal(form.get("line_items[0][quantity]"),"2");
      assert.equal(form.get("metadata[attributed_creator_id]"),"maya");
      assert.equal(form.get("line_items[0][price_data][unit_amount]"),"3200");
    }else if(path.pathname.endsWith("/expire"))session.status="expired";
    return Response.json(session);
  },()=>now);
  const pay=async(overrides={},bad=false)=>{
    session.status="complete";session.payment_status="paid";
    const stamp=Math.floor(now/1000);
    const body=Buffer.from(JSON.stringify({type:"checkout.session.completed",api_version:"2025-03-31.basil",livemode:false,
      id:"evt_Test",created:stamp,data:{object:{...session,...overrides}}}));
    const signature=createHmac("sha256",bad?"wrong":env.HD_TEST_WEBHOOK).update(stamp+".").update(body).digest("hex");
    await api.receive(body,"t="+stamp+",v1="+signature);
  };
  return {send,id,api,keys,db,session,pay,receipt,completion,history,advance:(n:number)=>now+=n,orders:()=>state.batch.orders};
}
test("[#401 RD-01] S-3 C-6 T-32 T-117 Stripe test is opt-in on one staging branch only",async()=>{
  assert.ok(ready(env));assert.equal(simulation(env),"pilot");
  for(const change of [{HELLODROP_ENV:"production"},{VERCEL_ENV:"production"},{LIVE_PAYMENTS:"on"},
    {HD_TEST_WEBHOOK:""},{HD_STRIPE_TEST:"0"},{STRIPE_SECRET_KEY:"sk_live_"+"mock"},
    {HELLODROP_STAGING:"wrong"},{HELLODROP_STAGING:undefined},{HELLODROP_ALLOW_SMS:"true"}])assert.equal(simulation({...env,...change}),undefined);
  const {send,id,api,orders}=await setup();
  assert.equal(await api.sync(id,"b"),undefined);
  assert.deepEqual(await send("customer","complete",{id}),{error:"provider"});
  assert.ok(!orders()[0].paid);
});
test("[#401 RD-02] A-8 C-11 T-25 T-42 session and signed notice agree before issuing one pass",async()=>{
  const {api,id,session,pay,orders}=await setup();
  assert.equal(await api.sync(id,"a"),session.url);
  await assert.rejects(pay({},true));await assert.rejects(pay({id:"cs_test_Different"}));
  // A valid signed signal cannot override the retrieved provider record.
  for(const patch of [{amount_total:1},{currency:"eur"},{payment_intent:"bad"},{client_reference_id:"wrong"},
      {metadata:{}},{livemode:true},{id:"cs_test_Wrong"},{mode:"setup"}]){
    const original={...session};
    Object.assign(session,patch);
    try{await assert.rejects(pay(original));}finally{Object.assign(session,original);}
  }
  assert.ok(!orders()[0].paid);
  await Promise.all([pay(),pay()]);
  const code=orders()[0].code;assert.ok(code);assert.equal(orders()[0].fee,150);
  await pay();assert.equal(orders()[0].code,code);
});
test("[#401 RD-02] T-26 only verified expiry recovers the inventory",async()=>{
  const {api,id,advance,orders,send}=await setup();
  await api.sync(id,"a");advance(300001);
  await send("customer","offer");assert.equal(orders().length,1);
  await api.sync(id);assert.equal(orders().length,0);
});
test("[#401 RD-03] C-30 T-31 T-78 refund blocks pickup before provider completion",async()=>{
  const {api,id,pay,orders,send,receipt}=await setup();
  await api.sync(id,"a");await pay();const code=orders()[0].code;
  await send("studio","refund",{id});
  assert.deepEqual(await send("restaurant","redeem",{code}),{error:"refunding"});
  receipt.amount=1;await assert.rejects(api.sync(id));assert.ok(!orders()[0].refund);
  receipt.amount=6400;receipt.status="pending";await api.sync(id);assert.ok(!orders()[0].refund);
  receipt.status="succeeded";await api.sync(id);
  assert.ok(orders()[0].refund);assert.deepEqual(await send("restaurant","check",{code}),{error:"refunded"});
});
test("[#401 RD-03] T-27 cancellation and late completion return full payment without a pass",async()=>{
  for(const cancel of [true,false]){
    const {api,id,pay,orders,send,advance}=await setup();
    await api.sync(id,"a");
    if(cancel)await send("studio","cancel");else advance(300000);
    await pay();assert.ok(orders()[0].refund);assert.ok(!orders()[0].code);
    assert.deepEqual(await send("restaurant","check"),{error:cancel?"window":"invalid"});
  }
});
test("[#401 RD-02] [#401 RD-03] T-26 T-31 busy payment checks rotate past three unresolved orders",async()=>{
  const batch=initial();
  batch.mode="test";
  let now=1800000000000;
  for(const id of ["a","b","c","expired","refund"]){
    const refund=id==="refund";
    batch.orders.push({id,units:1,buyer:id,phone:"2025550100",expires:now-1,
      paid:refund?now-100:undefined,stripe:{refundDue:refund}});
  }
  let state={batch,revision:0};
  const store:Store={
    async load(){return structuredClone(state);},
    async save(b,n){if(n!==state.revision)return false;state={batch:b,revision:n+1};return true;}
  };
  const calls:string[]=[];
  async function check(id:string){
    calls.push(id);
    if(id==="expired")state.batch.orders=state.batch.orders.filter(o=>o.id!==id);
    else if(id==="refund")state.batch.orders.find(o=>o.id===id)!.refund=now;
    else throw Error("Provider pending");
  }
  const tick=(visitor=true)=>sweep(store,check,visitor,()=>now);
  await Promise.all([tick(),tick(),tick()]);
  assert.deepEqual(calls,["a","b","c"]);
  now+=9999;assert.equal(await tick(),false);now++;
  assert.ok(await tick());
  assert.ok(!state.batch.orders.some(o=>o.id==="expired"));
  assert.ok(state.batch.orders.find(o=>o.id==="refund")!.refund);
  assert.equal(await tick(false),false);
  now+=20000;assert.ok(await tick(false));
  assert.deepEqual(calls.slice(3),["expired","refund","a","b","c"]);
});
test("[#401 RD-01] [#401 RD-03] C-30 T-117 a mode change closes checkout but preserves recovery",async()=>{
  const {api,id,pay,db,orders}=await setup();
  await api.sync(id,"a");await pay();
  const version=(await db.load()).batch.version;
  const change=(role:Actor["role"],action:string)=>run(db,{role,buyer:"a"},{action,id,version,code:orders()[0]?.code},()=>1800000000000);
  assert.deepEqual(await change("customer","hold"),{error:"mode"});
  assert.deepEqual(await change("customer","complete"),{error:"mode"});
  assert.ok("units" in await change("restaurant","check"));
  await change("studio","refund");assert.ok(orders()[0].stripe?.refundDue);
  await change("studio","cancel");await change("studio","restart");
  assert.equal(orders().length,1);
  await api.sync(id);assert.ok(orders()[0].refund);
  await change("studio","restart");assert.equal(orders().length,0);
});
test("[#401 RD-03] C-30 T-31 terminal failure needs a deliberate retry with fresh idempotency",async()=>{
  const {api,id,pay,receipt,send,orders,keys}=await setup();
  await api.sync(id,"a");await pay();
  await send("studio","refund",{id});
  receipt.status="failed";await api.sync(id);await api.sync(id);
  assert.equal(keys.length,1);
  const report=await send("studio","report");
  assert.ok("orders" in report&&Array.isArray(report.orders)&&report.orders[0].failed);
  await send("studio","retry-refund",{id,previous:"0"});
  receipt.status="succeeded";receipt.id="re_Retry";
  await api.sync(id);
  assert.equal(orders()[0].stripe?.refundId,"re_Retry");
  assert.ok(orders()[0].refund);
  assert.deepEqual(keys,["hd-refund-"+id,"hd-refund-"+id+"-1"]);
});
test("[#401 RD-02] [#403 RD-03] A-13 E-1 T-42 only an accepted pass consumes the acquisition premium",async()=>{
  for(const accepted of [false,true]){
    const {api,id,pay,send,db,advance}=await setup();
    await api.sync(id,"a");
    if(!accepted)advance(300000);
    await pay();
    if(accepted){await send("studio","refund",{id});await api.sync(id);}
    const {batch}=await db.load();
    const prior=batch.orders[0];assert.ok(prior.refund);assert.equal(!!prior.code,accepted);
    for(const archived of [false,true]){
      const b=initial();b.distribution=batch.distribution;
      if(archived)b.history=[batch];else b.orders.push(prior);
      b.orders.push({id:"new",buyer:"other",phone:prior.phone,units:1,expires:1800000900000,
        visit:{...prior.visit!,id:"new-visit"}});
      const next=b.orders.at(-1)!;
      acceptPayment(b,next,1800000500000);
      assert.equal(next.fee,accepted?75:150);assert.ok(next.code);
      assert.equal(next.reason,accepted&&!archived?"duplicate":undefined);
    }
  }
});

test("[#464 RD-01] C-13 C-14 T-24 T-25 T-74 missing notice after browser close uses the original event, not poll time",async()=>{
  const {api,id,completion,advance,orders,db,history}=await setup();
  await api.sync(id,"a");
  const event=completion();
  advance(301000);
  await assert.rejects(api.sync(id),/authoritative/);
  assert.equal(orders().length,1);
  assert.equal(orders()[0].paid,undefined);
  history.push(event);
  assert.equal(await sweep(db,api.sync,false,()=>1800000301000),true);
  assert.equal(orders()[0].paid,event.created*1000);
  const {code,fee}=orders()[0];
  assert.ok(code);assert.equal(fee,150);
  await api.sync(id);
  assert.equal(orders()[0].code,code);
  assert.equal((await db.load()).batch.audit.filter(a=>a.action==="payment-confirmed").length,1);
});

test("[#464 RD-01] C-13 C-14 T-24 T-25 matching session required even with authoritative history and concurrent webhook",async()=>{
  const {api,id,completion,pay,orders,history,db}=await setup();
  await api.sync(id,"a");
  const e=completion();
  for(const incompatible of [
    {...e,livemode:true}, {...e,created:e.created+10}, {...e,created:0}, {...e,created:undefined},
    {...e,id:"malformed"}, {...e,data:{object:{...e.data.object,id:"cs_test_Else"}}}
  ]){
    history.splice(0,history.length,incompatible);
    await assert.rejects(api.sync(id));
    assert.equal(orders()[0].code,undefined);
  }
  history.splice(0,history.length,e,{...e,id:"evt_conflict",created:e.created-1});
  await assert.rejects(api.sync(id),/reconciliation/);
  history.splice(0,history.length,{...e,api_version:"2024-06-20"});
  await Promise.all([api.sync(id),api.sync(id),pay()]);
  assert.equal(orders().length,1);
  assert.ok(orders()[0].code);
  assert.equal((await db.load()).batch.audit.filter(a=>a.action==="payment-confirmed").length,1);
});

test("[#464 RD-01] C-16 T-27 T-74 late, cancelled and deadline-overlapping recovered events cannot grant a pass",async()=>{
  for(const scenario of ["late","cancel","overlap"]){
    const {api,id,completion,history,orders,advance,send,keys}=await setup(1800000000500);
    await api.sync(id,"a");
    if(scenario==="cancel")await send("studio","cancel");
    else advance(scenario==="late"?301000:299900);
    history.push(completion());
    await api.sync(id);await api.sync(id);
    assert.ok(orders()[0].refund);
    assert.equal(orders()[0].code,undefined);
    assert.equal(keys.length,1);
  }
});

test("[#464 RD-02] S-3 O-12 T-24 T-32 real route rejects disabled, wrong host, invalid envelope, unavailable storage; valid replay is safe",async t=>{
  const now=Date.now();
  const {id,api,db,completion,session,orders}=await setup(now);
  await api.sync(id,"a");
  const event=completion();
  const stamp=Math.floor(now/1000);
  const saved=process.env;
  const host="staging-site.hellodrop.ai";
  let outage=true,calls=0;
  t.mock.method(globalThis,"fetch",async(input:string|URL,init:RequestInit={})=>{
    calls++;
    const url=new URL(String(input));
    if(url.origin==="https://api.stripe.com"&&url.pathname==="/v1/checkout/sessions/"+session.id)return Response.json(session);
    assert.equal(url.origin,"https://stagingref.supabase.co");
    if(outage)return new Response(null,{status:503});
    if(init.method==="PATCH"){
      const {batch,revision}=JSON.parse(String(init.body));
      if(!await db.save(batch,revision-1))return Response.json([]);
    }
    return Response.json([await db.load()]);
  });
  async function post(code:number,body=JSON.stringify(event),headers:Record<string,string>={}){
    const signature=createHmac("sha256",env.HD_TEST_WEBHOOK).update(stamp+".").update(body).digest("hex");
    const response=await POST(new Request("https://"+host+"/api/pilot-stripe",{method:"POST",body,
      headers:{host,"stripe-signature":"t="+stamp+",v1="+signature,...headers}}));
    assert.equal(response.status,code);
    assert.equal(await response.text(),"");
  }
  try{
    process.env={NODE_ENV:"test",...env,HD_STRIPE_TEST:"0"};await post(404);
    process.env={NODE_ENV:"test",...env,VERCEL_ENV:"production"};await post(404);
    process.env={NODE_ENV:"test",...env};
    await post(404,undefined,{host:"www.hellodrop.ai"});
    await post(400,undefined,{"stripe-signature":""});
    await post(400,undefined,{"stripe-signature":"invalid"});
    await post(400,undefined,{"content-length":"1000001"});
    await post(413,"x".repeat(1000001));
    await post(400,JSON.stringify({...event,livemode:true}));
    await post(400,JSON.stringify({...event,created:null}));
    assert.equal(calls,0);
    await post(400);assert.ok(calls>0);assert.equal(orders()[0].code,undefined);
    outage=false;await post(200);
    const code=orders()[0].code;assert.ok(code);
    await post(200);
    assert.equal(orders()[0].code,code);
    assert.equal((await db.load()).batch.audit.filter(a=>a.action==="payment-confirmed").length,1);
  }finally{process.env=saved;}
});
