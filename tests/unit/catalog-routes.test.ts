import {test} from "node:test";
import assert from "node:assert/strict";
import {randomBytes,randomUUID} from "node:crypto";
import {PGlite} from "@electric-sql/pglite";
import {differentOffer} from "../approved-offer-fixture";
import {migration} from "../connected-fixture";
import {simulated} from "../catalog-provider";
import {studioRun} from "../../lib/pilot/studio-run";
test("[#536 RD-01] [#493 RD-02] [#488 RD-01] [#488 RD-02] D-7 R-1 S-3 C-13 X-8 T-32 T-33 T-73 T-74 five hosted-style routes with independent offers, checkout returns, notices, counter and refunds",async()=>{
  const {NextRequest}=await import("next/server");
  const {POST:submit}=await import("../../app/api/simulation/route");
  const {POST:notice}=await import("../../app/api/pilot-stripe/route");
  const {GET:back}=await import("../../app/checkout/return/route");
  const {access,cookieName,issue}=await import("../../lib/simulation/access");
  const {catalogScope,marketCards}=await import("../../lib/pilot/publications");
  const db=new PGlite(),fake=simulated(true),oldEnv=process.env,oldFetch=globalThis.fetch;
  const server=globalThis as typeof globalThis & {hdConnected?:()=>Promise<PGlite>};
  const oldDb=server.hdConnected;
  try{
    const {id,draft,store}=await differentOffer(db,"2099-01-16",true);
    const owner=randomUUID(),founder=randomUUID();
    const ids=[id,randomUUID(),randomUUID(),randomUUID(),randomUUID()];
    for(const name of ["010_archive","011_catalog","012_pass_versions"])await db.exec("BEGIN;"+migration(name+".up")+"\nCOMMIT;");
    for(const [i,target] of ids.entries()){
      const v=i?1:3;
      await db.exec("RESET ROLE;SET ROLE hd_studio_app");
      if(i)await store.save({id:target,revision:0,draft:{...draft,name:"Garden "+i,price:String(25+i),
        restaurant:i===2?"Different Kitchen":draft.restaurant,address:i===3?"Other address":draft.address}});
      await db.query("select hd_studio.request_review($1,$2)",[target,v]);
      await db.exec("RESET ROLE;SET ROLE hd_run_app");
      await db.query("select hd_studio.accept_review($1,$2,$3)",[target,v,owner]);
      await db.exec("RESET ROLE;SET ROLE hd_studio_app");
      await db.query("select hd_studio.publish_review($1,$2,$3)",[target,v,founder]);
    }
    await db.exec("RESET ROLE;SET ROLE hd_run_app");
    const ref="a".repeat(20),host="staging-site.hellodrop.ai",origin="https://"+host,version=id+":3";
    process.env={NODE_ENV:"test",HD_STUDIO_SETUP:"1",HD_CATALOG_TEST:"1",HELLODROP_ENV:"staging",
      HD_STRIPE_TEST:"1",STRIPE_SECRET_KEY:["sk","test","offline"].join("_"),HD_TEST_WEBHOOK:fake.fixture.secret,
      HELLODROP_STAGING:"1",HELLODROP_ALLOW_SMS:"false",VERCEL_ENV:"preview",VERCEL_PROJECT_ID:"test",
      HD_STUDIO_PROJECT_ID:"test",LIVE_PAYMENTS:"off",HD_PILOT:"1",HD_PILOT_SERVER:randomBytes(32).toString("hex"),
      HD_REHEARSAL_KEY:randomBytes(32).toString("hex"),HELLODROP_PRODUCTION_SUPABASE_REF:"production",
      HELLODROP_STAGING_SUPABASE_REF:ref,HD_ACCESS_DIGESTS:[0,1,2].map(()=>randomBytes(32).toString("hex")).join("."),
      NEXT_PUBLIC_SUPABASE_URL:"https://"+ref+".supabase.co",NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:"t".repeat(64),
      HD_STUDIO_REF:ref,HD_STUDIO_POOL:"aws-0-us-west-2.pooler.supabase.com",HD_RUN_PASSWORD:randomBytes(32).toString("hex")};
    server.hdConnected=async()=>db;
    let expectedCheckoutVersion=version,expectedCheckoutUnits=1;
    globalThis.fetch=async(url,opts)=>{
      const u=new URL(String(url));assert.equal(u.origin,"https://api.stripe.com");
      if(u.pathname==="/v1/checkout/sessions"&&opts?.method==="POST"){
        const data=new URLSearchParams(String(opts.body));
        assert.equal(data.get("success_url"),origin+"/checkout/return?drop="+encodeURIComponent(expectedCheckoutVersion));
        assert.equal(data.get("cancel_url"),data.get("success_url")+"&cancelled=1");
        const units=expectedCheckoutUnits;
        const subtotal=(expectedCheckoutVersion===version?2700:2600)*units;
        const tax=Math.round(subtotal*825/10000),money=(cents:number)=>"$"+(cents/100).toFixed(2);
        assert.equal(Number(data.get("line_items[0][price_data][unit_amount]"))*Number(data.get("line_items[0][quantity]")),subtotal+tax);
        assert.equal(data.get("custom_text[submit][message]"),units+" × "+money(subtotal/units)+" = "+money(subtotal)+" · Tax "+money(tax)+" · Total "+money(subtotal+tax));
      }
      if(u.pathname.startsWith("/v1/checkout/sessions/")||u.pathname==="/v1/events")
        assert.equal(new Headers(opts?.headers).get("Stripe-Version"),"2025-03-31.basil");
      return fake.fixture.respond(u.pathname+u.search,opts?.method??"GET",new URLSearchParams(String(opts?.body??"")),new Headers(opts?.headers).get("Idempotency-Key"));
    };
    assert.ok(catalogScope(process.env,host));
    for(const change of [{HD_STUDIO_RUN:version},{HD_CUSTOMER_REHEARSAL_V2:"1"},{HD_VERIFY_PILOT:"1"},{HD_TEST_WEBHOOK:undefined},
      {HELLODROP_ALLOW_SMS:"true"},{VERCEL_ENV:"production"},{HD_STUDIO_REF:"other"}])
      assert.ok(!catalogScope({...process.env,...change},host));
    const gate=access(host);
    if(typeof gate==="string")throw Error("Expected gated sandbox");
    const cookies={customer:"",restaurant:"",studio:""};
    for(const role of ["customer","restaurant","studio"] as const)cookies[role]=cookieName(gate,role)+"="+issue(gate,role);
    const studioHost="staging-studio.hellodrop.ai",studio=access(studioHost);
    if(typeof studio==="string")throw Error("Expected Studio gate");
    assert.ok(!catalogScope(process.env,studioHost));
    assert.ok(catalogScope(process.env,studioHost,true));
    assert.ok(!catalogScope(process.env,host,true));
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
    const slides=await marketCards(host);
    assert.equal(slides.length,3);
    assert.equal(new Set(slides.flatMap(c=>c.drops.map(d=>d.run.id))).size,5);
    assert.deepEqual(slides.find(c=>c.drops.length===3)?.drops.map(d=>d.run.price_cents),[2600,2700,2900]);
    const selectedPack=(await marketCards(host,"frisco","drop-"+ids[1]+"-1"))[0];
    assert.equal(selectedPack.selectedRun,"studio-"+ids[1]+"-1");
    assert.equal(selectedPack.drops.length,3);
    assert.equal((await marketCards(host,"prosper","drop-"+id+"-3")).length,0);
    assert.equal((await marketCards(host,"frisco","drop-"+id+"-3"))[0].drops.find(d=>d.run.id==="studio-"+id+"-3")?.run.price_cents,2700);
    assert.equal((await send("customer","offer",{version:id+":2"})).status,404);
    assert.equal((await send("customer","offer",{version:undefined})).status,404);
    const offer=await send("customer","offer");
    assert.equal(offer.status,200);assert.equal((await offer.json()).stripe,true);
    cookies.customer+="; __Host-hd-studio-buyer="+offer.cookies.get("__Host-hd-studio-buyer")!.value;
    const redirect=await send("customer","hold",{phone:"2025550117",units:1});
    assert.equal(redirect.status,200);
    assert.match((await redirect.json()).redirect,/^https:\/\/checkout.stripe.com/);
    const unpaid=await (await send("customer","offer")).json();
    assert.equal((await back(new Request(origin+"/checkout/return",{headers:{host}}))).status,404);
    assert.equal((await back(new Request(origin+"/checkout/return?drop="+id+":2",{headers:{host}}))).status,404);
    const returnTo=await back(new Request(origin+"/checkout/return?drop="+encodeURIComponent(version),{headers:{host}}));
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
    const {passLibrary,hasDevicePass}=await import("../../lib/pilot/pass-library");
    const visitor=offer.cookies.get("__Host-hd-studio-buyer")!.value;
    assert.equal(await hasDevicePass(host,visitor),true);
    assert.equal(await hasDevicePass(host,randomBytes(32).toString("hex")),false);
    assert.equal(await hasDevicePass(host,undefined),false);
    assert.equal((await passLibrary(host,visitor)).length,1);
    assert.equal((await passLibrary(host,randomBytes(32).toString("hex"))).length,0);
    assert.equal((await passLibrary(host,undefined)).length,0);
    assert.equal(paid.receipt.total,2923);
    assert.match(paid.receipt.qr,/^data:image/);
    const alternate=ids[1]+":1";
    const find=async(version:string,method:string)=>await (await send("restaurant","check",
      {version,method,simulatePickup:true,code:paid.receipt.code,phone:"(202) 555-0117"})).json();
    const scanned=await find(alternate,"scan");
    const byPhone=await find(alternate,"phone");
    assert.equal(scanned.version,version);
    assert.equal(scanned.id,order);
    assert.equal(byPhone.matches.length,1);
    assert.equal(byPhone.matches[0].version,version);
    assert.equal(byPhone.matches[0].id,order);
    for(const method of ["scan","phone"]){
      for(const foreign of [ids[2],ids[3]])assert.equal((await find(foreign+":1",method)).error,"invalid");
    }
    assert.equal((await send("restaurant","redeem",{version:alternate,method:"phone",simulatePickup:true,
      id:order,selection:byPhone.matches[0].selection})).status,409);
    const report=await (await send("studio","report")).json();
    assert.ok(Array.isArray(report.orders),report.error??"Missing report");
    assert.equal(report.orders[0].total,2923);
    assert.equal(report.orders[0].dish,"Garden Taco Box");
    for(const other of ids.slice(1)){
      const alternative=other+":1";
      const remote=await (await send("customer","offer",{version:alternative})).json();
      assert.equal(remote.receipt,null);
      assert.equal(remote.free,13);
      assert.equal((await send("studio","refund",{id:order,version:alternative})).status,409);
      const checked=await send("restaurant","check",{version:alternative,method:"code",code:paid.receipt.pickupCode,simulatePickup:true});
      if(other===ids[2]||other===ids[3]){
        assert.equal(checked.status,409);
        assert.deepEqual(await checked.json(),{error:"invalid"});
      }else{
        const match=await checked.json();
        assert.equal(match.version,version);
        assert.equal(match.id,order);
        assert.equal(match.name,draft.name);
      }
    }
    assert.deepEqual(fake.refunds,[]);
    const refunded=await (await send("studio","refund",{id:order})).json();
    assert.ok(refunded.orders[0].refund);
    assert.equal((await passLibrary(host,visitor)).length,0);
    assert.equal((await send("studio","refund",{id:order})).status,409);
    assert.deepEqual(fake.refunds,[2923]);
    assert.equal((await send("restaurant","check",{code:paid.receipt.pickupCode,method:"code",simulatePickup:true})).status,409);
    expectedCheckoutUnits=2;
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
    const lookup=await (await send("restaurant","check",{version:ids[1]+":1",method:"code",code:receipt.receipt.pickupCode,simulatePickup:true})).json();
    assert.equal(lookup.version,version);
    assert.equal(lookup.id,pending.own.id);
    assert.equal((await send("restaurant","redeem",{id:lookup.id,method:"code",simulatePickup:true})).status,409);
    const handover={version:lookup.version,id:lookup.id,selection:lookup.selection,method:"code",simulatePickup:true};
    assert.equal((await send("restaurant","redeem",{...handover,version:ids[1]+":1"})).status,409);
    const pair=await Promise.all([send("restaurant","redeem",handover),send("restaurant","redeem",handover)]);
    assert.deepEqual(pair.map(r=>r.status).sort(),[200,409]);
    const after=await (await send("customer","offer")).json();
    assert.ok(after.receipt.used);
    expectedCheckoutUnits=1;
    const third=await send("customer","hold",{previous:after.receipt.code,phone:"2145550118",units:1});
    assert.equal(third.status,200);
    assert.equal(fake.lines.length,3);
    await db.exec("RESET ROLE;SET ROLE hd_studio_app");
    await db.query("select hd_studio.stop_sales($1,3)",[id]);
    await db.exec("RESET ROLE;SET ROLE hd_run_app");
    assert.equal((await marketCards(host)).length,3);
    assert.equal((await marketCards(host)).flatMap(c=>c.drops).length,4);
    assert.equal(await hasDevicePass(host,visitor),true);
    const library=await passLibrary(host,visitor);
    assert.equal(library.length,1);
    assert.ok(library[0].receipt.used);
    assert.equal(library[0].receipt.qr,"");
    for(let i=0;i<5;i++){
      const failed=await send("restaurant","check",{version:ids[i%2]+(i%2?":1":":3"),method:["code","scan","phone"][i%3],code:"bad",phone:"bad"});
      assert.deepEqual(await failed.json(),{error:"invalid"});
    }
    const blocked=await send("restaurant","check",{version:ids[4]+":1",method:"code",code:lookup.pickupCode});
    assert.deepEqual(await blocked.json(),{error:"rate"});
    assert.equal((await marketCards(host,"frisco","drop-"+id+"-3")).length,1);
    // Same device/phone, a different pack: independent stock and totals.
    expectedCheckoutVersion=ids[1]+":1";
    expectedCheckoutUnits=1;
    const alternateBefore=await (await send("customer","offer",{version:expectedCheckoutVersion})).json();
    assert.equal(alternateBefore.free,13);
    const otherPack=await send("customer","hold",{version:expectedCheckoutVersion,phone:"2145550117",units:1});
    assert.equal(otherPack.status,200);
    const otherPending=await (await send("customer","offer",{version:expectedCheckoutVersion})).json();
    assert.ok(otherPending.own?.id);
    assert.notEqual(otherPending.own.id,pending.own.id);
    const [otherBody,otherSignature]=fake.confirm(otherPending.own.id,Date.now(),"2025-09-30.clover")();
    assert.equal((await notice(new Request(origin+"/api/pilot-stripe",{method:"POST",headers:{host,"stripe-signature":otherSignature},body:otherBody.toString()}))).status,200);
    const otherPaid=await (await send("customer","offer",{version:expectedCheckoutVersion})).json();
    assert.equal(otherPaid.receipt.total,2815);
    assert.equal(otherPaid.free,12);
    const twoPacks=await passLibrary(host,visitor);
    assert.ok(twoPacks.some(p=>p.receipt.total===5846));
    assert.ok(twoPacks.some(p=>p.receipt.total===2815));
    const independent=await (await send("studio","report")).json();
    assert.ok(independent.orders.some((o:{dish:string;total:number})=>o.dish==="Garden Taco Box"&&o.total===5846));
    const alternateReport=await (await send("studio","report",{version:expectedCheckoutVersion})).json();
    assert.ok(alternateReport.orders.some((o:{dish:string;total:number})=>o.dish==="Garden 1"&&o.total===2815));
    assert.ok(!independent.orders.some((o:{dish:string})=>o.dish==="Garden 1"));
    assert.ok(!alternateReport.orders.some((o:{dish:string})=>o.dish==="Garden Taco Box"));
  }finally{
    globalThis.fetch=oldFetch;process.env=oldEnv;server.hdConnected=oldDb;
    await db.close();
  }
});


test("[#488 RD-02] X-8 T-33 Active Central pickup windows first, even after sales close",async()=>{
  const {upcomingPickups}=await import("../../lib/pilot/pickup-directory");
  const window=(date:string,start:string,end:string)=>({terms:{date,start,end}});
  const today=window("2027-01-15","18:00","20:00");
  const next=window("2027-01-16","15:00","16:00");
  const late=window("2027-01-15","20:00","21:30");
  const ended=window("2027-01-15","15:00","19:00");
  // 19:00 in Dallas is already the next UTC day.
  const now=Date.parse("2027-01-16T01:00:00Z");
  assert.deepEqual(upcomingPickups([next,late,ended,today,{...next,cancelled:now}],now),[today,late,next]);
});

test("[#493 RD-02] X-8 T-33 Shared phone lists both eligible Drops and never guesses on ambiguous QR",async()=>{
  const {pickupLookup}=await import("../../lib/pilot/pickup-directory");
  const now=Date.parse("2027-01-16T01:00:00Z");
  const entry=(version:string,end:string,cancelled?:number)=>({version,source:{read:async()=>({
    terms:{restaurant:"Cafe",city:"Prosper",address:"1 Test",date:"2027-01-15",start:"18:00",end},
    state:{cancelled,orders:[{paid:now-100,code:"TOKEN",phone:"+12025550110"}]}
  })}});
  const choices=[entry("a","20:00"),entry("b","20:15"),entry("c","18:59"),entry("d","20:00",now)] as unknown as Parameters<typeof pickupLookup>[0];
  const result=await pickupLookup(choices,{action:"check",version:"a",method:"phone",phone:"202-555-0110"},now);
  assert.ok(Array.isArray(result));
  assert.deepEqual(result.map(e=>e.version),["a","b"]);
  assert.equal(await pickupLookup(choices,{action:"check",version:"b",method:"scan",code:"TOKEN"},now),"ambiguous");
});
