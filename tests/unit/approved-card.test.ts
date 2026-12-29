import {test} from "node:test";
import assert from "node:assert/strict";
import {createHmac,randomBytes} from "node:crypto";
import {PGlite} from "@electric-sql/pglite";
import {paymentLine} from "../../lib/money/payment-line";
import {differentOffer} from "../approved-offer-fixture";
import {studioRun} from "../../lib/pilot/studio-run";
import {studioTestGateway,sweep} from "../../lib/pilot/stripe";
import {run,type Input} from "../../lib/pilot/run";
test("[#474 RD-01] C-2 C-3 T-5 included tax stays within the displayed and charged total",()=>{
  assert.equal(paymentLine(2,2700,"included",{tax:412,total:5400}),
    "2 × $27.00 = $54.00 · Tax included $4.12 · Total $54.00");
});
type OfflineProvider={respond:(path:string,method:string,body:URLSearchParams,key:string|null)=>Promise<Response>;secret:string};
function simulated(){
  const secret="whsec_"+randomBytes(32).toString("hex");
  const sessions=new Map<string,{id:string;metadata:{claim_id:string};client_reference_id:string;payment_intent:string;amount_total:number;status:string;payment_status:string;url:string}>();
  const events:unknown[]=[];
  const lines:{name:string;units:number;total:number}[]=[],refunds:number[]=[];
  const results=new Map<string,object>(),keys:string[]=[];
  let next:"interrupt"|"failed"|"succeeded"="succeeded";
  const fixture:OfflineProvider={secret,async respond(path,method,body,key){
    if(path==="/v1/checkout/sessions"&&method==="POST"){
      const order=body.get("client_reference_id")!;
      assert.equal(order,key);assert.equal(body.get("metadata[claim_id]"),order);
      assert.equal(body.get("payment_intent_data[metadata][claim_id]"),order);
      const known=[...sessions.values()].find(s=>s.client_reference_id===order);
      if(known)return Response.json(known);
      const id="cs_test_"+randomBytes(8).toString("hex");
      const cents=Number(body.get("line_items[0][price_data][unit_amount]")),units=Number(body.get("line_items[0][quantity]"));
      const name=body.get("line_items[0][price_data][product_data][name]")!;
      assert.equal(body.get("custom_text[submit][message]"),cents===5846
        ?"2 × $27.00 = $54.00 · Tax $4.46 · Total $58.46"
        :"1 × $27.00 = $27.00 · Tax $2.23 · Total $29.23");
      lines.push({name,units,total:cents*units});
      const s={id,object:"checkout.session",payment_intent:"pi_"+id,amount_total:cents*units,mode:"payment",currency:"usd",livemode:false,
        status:"open",payment_status:"unpaid",url:"https://checkout.stripe.com/c/pay/"+id,metadata:{claim_id:order},client_reference_id:order};
      sessions.set(id,s);return Response.json(s);
    }
    if(path.startsWith("/v1/events?")&&method==="GET")return Response.json({data:events,has_more:false});
    if(path==="/v1/refunds"&&method==="POST"){
      const intent=body.get("payment_intent"),amount=Number(body.get("amount"));
      const s=[...sessions.values()].find(v=>v.payment_intent===intent);
      assert.ok(s&&amount===s.amount_total&&key);
      keys.push(key);
      const known=results.get(key);
      if(known)return Response.json(known);
      const first="hd-refund-"+s.client_reference_id;
      assert.equal(key,results.has(first)?first+"-1":first);
      refunds.push(amount);
      const outcome=next;next="succeeded";
      const result={object:"refund",id:"re_"+randomBytes(8).toString("hex"),payment_intent:intent,amount,currency:"usd",livemode:false,
        status:outcome==="failed"?"failed":"succeeded"};
      results.set(key,result);
      if(outcome==="interrupt")throw Error("Response lost");
      return Response.json(result);
    }
    const s=sessions.get(path.split("/")[4]);assert.ok(s);
    if(method==="POST"&&path.endsWith("/expire"))s.status="expired";
    else assert.equal(method,"GET");
    return Response.json(s);
  }};
  function confirm(id:string,now:number,version="2025-03-31.basil"){
    const item=[...sessions.values()].find(s=>s.client_reference_id===id)!;
    assert.equal(item.status,"open");
    item.status="complete";item.payment_status="paid";
    const event={id:"evt_"+randomBytes(8).toString("hex"),api_version:version,livemode:false,created:Math.floor(now/1000),
      type:"checkout.session.completed",data:{object:{id:item.id,object:"checkout.session"}}};
    events.push(event);
    return (changes:Record<string,unknown>={})=>{
      const t=Math.floor(now/1000);
      const bytes=Buffer.from(JSON.stringify({...event,data:{object:{...event.data.object,...changes}}}));
      const header="t="+t+",v1="+createHmac("sha256",secret).update(t+".").update(bytes).digest("hex");
      return [bytes,header] as const;
    };
  }
  return {fixture,confirm,lines,refunds,keys,sessions,nextRefund:(value:"interrupt"|"failed")=>{next=value;}};
}
test("[#474 RD-01] [#474 RD-02] C-13 C-14 X-8 T-5 T-24 T-25 T-27 T-31 T-33 signed test checkout and separate refund",async()=>{
 const db=new PGlite();
 try{
   const {id,open}=await differentOffer(db,"2099-01-16",true);
   const {migration}=await import("../connected-fixture");
   await db.exec("BEGIN;"+migration("009_studio_card.down")+"\nCOMMIT;");
   await db.exec("BEGIN;"+migration("009_studio_card.up")+"\nCOMMIT;");
   for(const role of ["hd_studio_app","hd_run_app","service_role"]){
     await db.exec("SET ROLE "+role);
     await assert.rejects(open(),/permission denied/);
     await db.exec("RESET ROLE");
   }
   await open();
   await db.exec("SET ROLE hd_run_app");
   const source=studioRun(db,{id,revision:3,card:true});
   await assert.rejects(studioRun(db,{id,revision:3}).read(),/Wrong payment mode/);
   const store=source.store(false);
   const {batch:initial}=await store.load();
   assert.equal(initial.mode,"test");
   const version=initial.version;
   const fake=simulated();
   const env={HELLODROP_ENV:"staging",HELLODROP_STAGING:"1",LIVE_PAYMENTS:"off",HD_PILOT:"1",
    HD_STRIPE_TEST:"1",HELLODROP_ALLOW_SMS:"false",HD_TEST_WEBHOOK:fake.fixture.secret,
    STRIPE_SECRET_KEY:["sk","test","offline"].join("_"),HD_STUDIO_STRIPE_RUN:version};
   const request:typeof fetch=async(url,opts)=>{
     const u=new URL(String(url));
     assert.equal(u.origin,"https://api.stripe.com");
     return fake.fixture.respond(u.pathname+u.search,opts?.method??"GET",
       new URLSearchParams(String(opts?.body??"")),new Headers(opts?.headers).get("Idempotency-Key"));
   };
   let now=Date.now();const clock=()=>now;
   const payments=await studioTestGateway(store,env,request,clock);
   const actor={studioRun:true,rehearsal:true,stripe:true};
   const act=(buyer:string,input:Input)=>run(store,{role:"customer",buyer,...actor},input,clock);
   const scan=(code:string)=>run(store,{role:"restaurant",buyer:"",...actor},
      {action:"check",method:"code",code,simulatePickup:true},clock);
   const refund=(target:string)=>run(store,{role:"studio",buyer:"",...actor},
      {action:"refund",version,id:target},clock);
   await assert.rejects(studioTestGateway(store,{...env,HD_STUDIO_STRIPE_RUN:"wrong"},request,clock));
   await assert.rejects(studioTestGateway(store,{...env,LIVE_PAYMENTS:"on"},request,clock));
   for(const [buyer,units,cents] of [["2025550111",2,5846],["2025550112",1,2923]] as const){
      const hold=await act(buyer,{action:"hold",phone:buyer,version,units});
      assert.ok("own" in hold&&hold.own);const target=hold.own.id;
      assert.equal(hold.receipt,null);
      assert.ok(!JSON.stringify(hold.own).includes("pickupCode"));
      assert.deepEqual(await act(buyer,{action:"complete",version,id:target}),{error:"access"});
      assert.equal(await payments.sync(target,"someone-else"),undefined);
      assert.match((await payments.sync(target,buyer))!,/^https:\/\/checkout.stripe.com/);
      assert.deepEqual(fake.lines.at(-1),{name:units+" × Garden Taco Box",units:1,total:cents});
      now+=4000;
      const notice=fake.confirm(target,now);
      const live=fake.sessions.get((await store.load()).batch.orders.find(o=>o.id===target)!.stripe!.session!)!;
      live.payment_status="unpaid";
      await assert.rejects(payments.receive(...notice({payment_status:"paid"})),/Unconfirmed/);
      live.payment_status="paid";
      live.amount_total=cents+1;
      await assert.rejects(payments.receive(...notice({amount_total:cents})));
      live.amount_total=cents;
      assert.equal((await store.load()).batch.orders.find(o=>o.id===target)!.paid,undefined);
      await Promise.all([payments.receive(...notice()),payments.receive(...notice())]);
      const paid=await act(buyer,{action:"offer"});
      assert.ok("receipt" in paid&&paid.receipt&&"total" in paid.receipt&&paid.receipt.pickupCode);
      assert.equal(paid.receipt.total,cents);
      const code=paid.receipt.pickupCode;
      const match=await scan(code);
      assert.ok("id" in match&&match.id===target);
      if(units===2){
         const ok=await run(store,{role:"restaurant",buyer:"",handover:true,...actor},
          {action:"redeem",id:target,method:"code",simulatePickup:true},clock);
         assert.ok("used" in ok&&ok.used);
         assert.ok("error" in await scan(code));
         assert.ok("error" in await refund(target));
      }else{
         const attempts=await Promise.all([refund(target),refund(target)]);
         assert.equal(attempts.filter(a=>!("error" in a)).length,1);
         assert.deepEqual(await scan(code),{error:"refunding"});
         await payments.sync(target);await payments.sync(target);
         assert.deepEqual(fake.refunds,[2923]);
         assert.deepEqual(await scan(code),{error:"refunded"});
         const qr=await run(store,{role:"restaurant",buyer:"",...actor},
          {action:"check",method:"scan",code:paid.receipt.code,simulatePickup:true},clock);
         assert.deepEqual(qr,{error:"refunded"});
      }
   }
   const {batch,revision}=await store.load();
   assert.equal(batch.audit.filter(a=>a.action==="refund-confirmed").length,1);
   assert.equal(batch.audit.filter(a=>a.action==="payment-confirmed").length,2);
   for(const change of ["remove","reuse","refund","quantity","mode","duplicate","audit","identity","code"]){
     const copy=structuredClone(batch);
     const [picked,refunded]=copy.orders;
     switch(change){
       case "remove":copy.orders.pop();break;
       case "reuse":delete picked.used;break;
       case "refund":delete refunded.refund;delete refunded.stripe!.refundDue;break;
       case "quantity":picked.units--;break;
       case "mode":delete copy.mode;break;
       case "duplicate":copy.orders.push(refunded);break;
       case "audit":copy.audit.shift();break;
       case "identity":refunded.stripe!.intent="pi_Other";break;
       case "code":refunded.pickupCode=picked.pickupCode;break;
     }
     assert.equal(await store.save(copy,revision),false,change);
   }
   assert.deepEqual((await store.load()).batch,batch);
   await db.exec("RESET ROLE");
   await assert.rejects(db.exec("BEGIN;"+migration("009_studio_card.down")+"\nCOMMIT;"),/Preserve all test card records/);
   await db.exec("ROLLBACK");
   assert.deepEqual((await store.load()).batch,batch);
 }finally{await db.close();}
});

test("[#474 RD-03] S-3 O-12 T-32 T-73 T-74 private API, browser return and webhook use the same approved revision",async()=>{
  const {NextRequest}=await import("next/server");
  const {POST:submit}=await import("../../app/api/simulation/route");
  const {POST:notice}=await import("../../app/api/pilot-stripe/route");
  const {GET:back}=await import("../../app/checkout/return/route");
  const {access,cookieName,issue}=await import("../../lib/simulation/access");
  const {runPin}=await import("../../lib/pilot/studio-run");
  const db=new PGlite(),fake=simulated(),oldEnv=process.env,oldFetch=globalThis.fetch;
  const server=globalThis as typeof globalThis & {hdConnected?:()=>Promise<PGlite>};
  const oldDb=server.hdConnected;
  try{
    const {id,open}=await differentOffer(db,"2099-01-16",true);
    await open();await db.exec("SET ROLE hd_run_app");
    const ref="a".repeat(20),host="staging-site.hellodrop.ai",origin="https://"+host,version=id+":3";
    process.env={NODE_ENV:"test",HD_STUDIO_SETUP:"1",HD_STUDIO_STRIPE_RUN:version,HELLODROP_ENV:"staging",
      HD_STRIPE_TEST:"1",STRIPE_SECRET_KEY:["sk","test","offline"].join("_"),HD_TEST_WEBHOOK:fake.fixture.secret,
      HELLODROP_STAGING:"1",HELLODROP_ALLOW_SMS:"false",VERCEL_ENV:"preview",VERCEL_PROJECT_ID:"test",
      HD_STUDIO_PROJECT_ID:"test",LIVE_PAYMENTS:"off",HD_PILOT:"1",HD_PILOT_SERVER:randomBytes(32).toString("hex"),
      HD_REHEARSAL_KEY:randomBytes(32).toString("hex"),HELLODROP_PRODUCTION_SUPABASE_REF:"production",
      HELLODROP_STAGING_SUPABASE_REF:ref,HD_ACCESS_DIGESTS:[0,1,2].map(()=>randomBytes(32).toString("hex")).join("."),
      NEXT_PUBLIC_SUPABASE_URL:"https://"+ref+".supabase.co",NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:"t".repeat(64),
      HD_STUDIO_REF:ref,HD_STUDIO_POOL:"aws-0-us-west-2.pooler.supabase.com",HD_RUN_PASSWORD:randomBytes(32).toString("hex")};
    server.hdConnected=async()=>db;
    globalThis.fetch=async(url,opts)=>{
      const u=new URL(String(url));assert.equal(u.origin,"https://api.stripe.com");
      if(u.pathname.startsWith("/v1/checkout/sessions/")||u.pathname==="/v1/events")
        assert.equal(new Headers(opts?.headers).get("Stripe-Version"),"2025-03-31.basil");
      return fake.fixture.respond(u.pathname+u.search,opts?.method??"GET",new URLSearchParams(String(opts?.body??"")),new Headers(opts?.headers).get("Idempotency-Key"));
    };
    assert.ok(runPin(process.env,host)?.card);
    for(const change of [{HD_STUDIO_RUN:version},{HD_CUSTOMER_REHEARSAL_V2:"1"},{HD_VERIFY_PILOT:"1"},{HD_TEST_WEBHOOK:undefined},
      {HELLODROP_ALLOW_SMS:"true"},{VERCEL_ENV:"production"},{HD_STUDIO_REF:"other"}])
      assert.equal(runPin({...process.env,...change},host),undefined);
    const gate=access(host);
    if(typeof gate==="string")throw Error("Expected gated sandbox");
    const cookies={customer:"",restaurant:"",studio:""};
    for(const role of ["customer","restaurant","studio"] as const)cookies[role]=cookieName(gate,role)+"="+issue(gate,role);
    const studioHost="staging-studio.hellodrop.ai",studio=access(studioHost);
    if(typeof studio==="string")throw Error("Expected Studio gate");
    assert.equal(runPin(process.env,studioHost),undefined);
    assert.ok(runPin(process.env,studioHost,true)?.card);
    assert.equal(runPin(process.env,host,true),undefined);
    cookies.studio=cookieName(studio,"studio")+"="+issue(studio,"studio");
    function send(role:keyof typeof cookies,action:string,extra:Record<string,unknown>={},suffix="?run=studio",on=role==="studio"?studioHost:host){
      const origin="https://"+on;
      return submit(new NextRequest(origin+"/api/simulation"+suffix,{method:"POST",headers:{host:on,origin,cookie:cookies[role],
        "content-type":"application/json"},body:JSON.stringify({action,version,...extra})}));
    }
    assert.equal((await send("customer","offer",{},"")).status,404);
    assert.equal((await send("customer","report")).status,403);
    assert.equal((await send("studio","report",{},"?run=studio",host)).status,403);
    assert.equal((await send("restaurant","refund")).status,403);
    const offer=await send("customer","offer");
    assert.equal(offer.status,200);assert.equal((await offer.json()).stripe,true);
    cookies.customer+="; __Host-hd-studio-buyer="+offer.cookies.get("__Host-hd-studio-buyer")!.value;
    const redirect=await send("customer","hold",{phone:"2025550117",units:1});
    assert.equal(redirect.status,200);
    assert.match((await redirect.json()).redirect,/^https:\/\/checkout.stripe.com/);
    const unpaid=await (await send("customer","offer")).json();
    const returnTo=await back(new Request(origin+"/checkout/return",{headers:{host}}));
    assert.equal(returnTo.headers.get("location"),"/frisco/studio/drop-"+id+"-3#checkout");
    assert.equal(unpaid.receipt,null);
    const order=unpaid.own.id;
    // A signed event from a different API rendering has no usable financial snapshot.
    const [body,sig]=fake.confirm(order,Date.now(),"2024-06-20")();
    const webhook=(signature:string)=>notice(new Request(origin+"/api/pilot-stripe",{method:"POST",headers:{host,"stripe-signature":signature},body:body.toString()}));
    assert.equal((await webhook("bad")).status,400);
    assert.equal((await webhook(sig)).status,200);
    assert.equal((await webhook(sig)).status,200);
    const paid=await (await send("customer","offer")).json();
    assert.equal(paid.receipt.total,2923);
    assert.match(paid.receipt.qr,/^data:image/);
    const report=await (await send("studio","report")).json();
    assert.ok(Array.isArray(report.orders),report.error??"Missing report");
    assert.equal(report.orders[0].total,2923);
    assert.equal(report.orders[0].dish,"Garden Taco Box");
    const refunded=await (await send("studio","refund",{id:order})).json();
    assert.ok(refunded.orders[0].refund);
    assert.equal((await send("studio","refund",{id:order})).status,409);
    assert.deepEqual(fake.refunds,[2923]);
    assert.equal((await send("restaurant","check",{code:paid.receipt.pickupCode,method:"code",simulatePickup:true})).status,409);
    const second=await send("customer","hold",{phone:"2145550117",units:2});
    assert.equal(second.status,200);
    const pending=await (await send("customer","offer",{checkReturn:true})).json();
    assert.equal(pending.receipt,null);
    assert.ok(pending.own.id);
    // The webhook is lost. History uses another version, with only a session ID.
    const missing=fake.confirm(pending.own.id,Date.now(),"2025-09-30.clover");
    const recovered=await (await send("customer","offer",{checkReturn:true})).json();
    assert.equal(recovered.receipt.total,5846);
    const [later,signature]=missing();
    const replay=await notice(new Request(origin+"/api/pilot-stripe",{method:"POST",headers:{host,"stripe-signature":signature},body:later.toString()}));
    assert.equal(replay.status,200);
    const receipt=await (await send("customer","offer")).json();
    assert.equal(receipt.receipt.pickupCode,recovered.receipt.pickupCode);
    const {batch}=await studioRun(db,{id,revision:3,card:true}).store(false).load();
    for(const target of [order,pending.own.id]){
      assert.equal(batch.orders.filter(o=>o.id===target&&o.paid&&o.code).length,1);
      assert.equal(batch.audit.filter(a=>a.order===target&&a.action==="payment-confirmed").length,1);
    }
    const lookup=await (await send("restaurant","check",{method:"code",code:receipt.receipt.pickupCode,simulatePickup:true})).json();
    assert.equal(lookup.id,pending.own.id);
    assert.equal((await send("restaurant","redeem",{id:lookup.id,method:"code",simulatePickup:true})).status,409);
    const handover={id:lookup.id,selection:lookup.selection,method:"code",simulatePickup:true};
    const pair=await Promise.all([send("restaurant","redeem",handover),send("restaurant","redeem",handover)]);
    assert.deepEqual(pair.map(r=>r.status).sort(),[200,409]);
    const after=await (await send("customer","offer")).json();
    assert.ok(after.receipt.used);
    const third=await send("customer","hold",{previous:after.receipt.code,phone:"2145550118",units:1});
    assert.equal(third.status,200);
    assert.equal(fake.lines.length,3);
  }finally{
    globalThis.fetch=oldFetch;process.env=oldEnv;server.hdConnected=oldDb;
    await db.close();
  }
});

test("[#474 RD-01] [#474 RD-02] T-24 T-25 T-31 T-33 expiry, late payment, menu edit and refund recovery use the locked cents",async()=>{
 const db=new PGlite();
 try{
   const {id,open,store:writer,draft}=await differentOffer(db,"2099-01-16",true);
   await open();await db.exec("SET ROLE hd_run_app");
   const store=studioRun(db,{id,revision:3,card:true}).store(false);
   const version=id+":3",fake=simulated();
   const env={HELLODROP_ENV:"staging",HELLODROP_STAGING:"1",LIVE_PAYMENTS:"off",HD_PILOT:"1",
     HD_STRIPE_TEST:"1",HELLODROP_ALLOW_SMS:"false",HD_TEST_WEBHOOK:fake.fixture.secret,
     STRIPE_SECRET_KEY:["sk","test","offline"].join("_"),HD_STUDIO_STRIPE_RUN:version};
   const request:typeof fetch=async(url,opts)=>{
     const u=new URL(String(url));assert.equal(u.origin,"https://api.stripe.com");
     return fake.fixture.respond(u.pathname+u.search,opts?.method??"GET",
       new URLSearchParams(String(opts?.body??"")),new Headers(opts?.headers).get("Idempotency-Key"));
   };
   let now=Date.now();const clock=()=>now;
   const payments=await studioTestGateway(store,env,request,clock);
   const actor={studioRun:true,rehearsal:true,stripe:true};
   const act=(buyer:string,input:Input)=>run(store,{role:"customer",buyer,...actor},input,clock);
   const check=(code:string)=>run(store,{role:"restaurant",buyer:"",...actor},
     {action:"check",method:"code",code,simulatePickup:true},clock);
   const start=async(buyer:string,units:number)=>{
     const held=await act(buyer,{action:"hold",phone:buyer,version,units});
     assert.ok("own" in held&&held.own);assert.equal(held.receipt,null);
     const target=held.own.id;
     assert.ok(await payments.sync(target,buyer));
     assert.equal(fake.lines.at(-1)?.total,units===2?5846:2923);
     return target;
   };
   const read=async(target:string)=>(await store.load()).batch.orders.find(o=>o.id===target)!;
   const expire=await start("2025550120",2);
   const session=(await read(expire)).stripe!.session!;
   now+=301000;
   assert.equal(await sweep(store,payments.sync,true,clock),true);
   assert.equal(fake.sessions.get(session)?.status,"expired");
   assert.equal(await read(expire),undefined);
   const free=await act("2025550120",{action:"offer"});
   assert.ok("free" in free&&free.free===13);
   assert.deepEqual(fake.refunds,[]);

   // Simulate Stripe accepting a late payment and refund, then dropping the response.
   const late=await start("2025550121",2);
   now+=301000;
   const lateNotice=fake.confirm(late,now,"2024-06-20");
   fake.nextRefund("interrupt");
   await assert.rejects(payments.receive(...lateNotice()),/Response lost/);
   const owed=await read(late);
   assert.ok(owed.paid&&owed.stripe?.refundDue&&!owed.code&&!owed.refund);
   const noPass=await act("2025550121",{action:"offer"});
   assert.ok("receipt" in noPass&&noPass.receipt===null);
   assert.ok("error" in await check(owed.pickupCode!));
   now+=31000;
   assert.equal(await sweep(store,payments.sync,false,clock),true);
   await payments.receive(...lateNotice());
   assert.deepEqual(fake.keys,["hd-refund-"+late,"hd-refund-"+late]);
   assert.deepEqual(fake.refunds,[5846]);
   assert.ok((await read(late)).refund);

   const pending=await start("2025550124",1);
   const buyer="2025550122",target=await start(buyer,1);
   now+=4000;
   const accepted=fake.confirm(target,now);
   await payments.receive(...accepted());
   await db.exec("RESET ROLE; SET ROLE hd_studio_app");
   await writer.save({id,revision:3,draft:{...draft,name:"Family Taco Box",price:"43",tax:"0"}});
   await db.exec("RESET ROLE; SET ROLE hd_run_app");
   await payments.receive(...accepted());
   assert.deepEqual(await act("2025550123",{action:"hold",version,units:1,phone:"2025550123"}),{error:"paused"});
   const original=await act(buyer,{action:"offer"});
   assert.ok("receipt" in original&&original.receipt&&"total" in original.receipt);
   assert.equal(original.receipt.total,2923);assert.equal(original.receipt.name,"Garden Taco Box");
   const code=original.receipt.pickupCode!;
   const staff=await check(code);
   assert.ok("id" in staff&&staff.id===target&&"name" in staff&&staff.name==="Garden Taco Box"&&staff.total===2923);

   const operator=(action:string,previous?:string)=>run(store,{role:"studio",buyer:"",...actor},
     {action,version,id:target,previous},clock);
   assert.ok(!("error" in await operator("refund")));
   fake.nextRefund("failed");
   await payments.sync(target);
   const failed=(await read(target)).stripe!;
   assert.ok(failed.failed&&failed.refundDue&&failed.refundId);
   assert.deepEqual(await check(code),{error:"refunding"});
   await payments.sync(target);
   assert.equal(fake.keys.length,3);
   assert.ok("error" in await operator("retry-refund","1"));
   // The database must refuse an invented attempt or omitted failure history.
   for(const [attempt,history] of [[2,[failed.refundId]],[1,[]]] as const){
     const {batch,revision}=await store.load();
     const stripe=batch.orders.find(o=>o.id===target)!.stripe!;
     delete stripe.refundId;stripe.failed=false;stripe.attempt=attempt;stripe.failedRefunds=[...history];
     assert.equal(await store.save(batch,revision),false);
   }
   now+=2000;
   assert.ok(!("error" in await operator("retry-refund","0")));
   assert.ok("error" in await operator("retry-refund","0"));
   await payments.sync(target);await payments.receive(...accepted());
   const done=await read(target);
   assert.ok(done.refund&&!done.stripe?.refundDue);
   assert.equal(done.stripe?.attempt,1);
   assert.deepEqual(done.stripe?.failedRefunds,[failed.refundId]);
   assert.deepEqual(fake.keys.slice(2),["hd-refund-"+target,"hd-refund-"+target+"-1"]);
   assert.deepEqual(fake.refunds,[5846,2923,2923]);
   assert.deepEqual(await check(code),{error:"refunded"});

   // Cancel while a second checkout is already in flight. Its signed payment
   // arrives inside the five-minute hold but may no longer generate a pass.
   const snapshot=await store.load();
   snapshot.batch.cancelled=now;
   assert.equal(await store.save(snapshot.batch,snapshot.revision),true);
   now+=1000;
   const afterCancel=fake.confirm(pending,now);
   await payments.receive(...afterCancel());await payments.receive(...afterCancel());
   const returned=await read(pending);
   assert.ok(returned.paid&&returned.refund&&!returned.code);
   assert.deepEqual(fake.refunds,[5846,2923,2923,2923]);
   assert.ok("error" in await check(returned.pickupCode!));
 }finally{await db.close();}
});
