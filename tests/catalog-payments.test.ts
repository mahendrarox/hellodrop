import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {PGlite} from "@electric-sql/pglite";
import {differentOffer} from "./approved-offer-fixture";
import {migration} from "./connected-fixture";
import {catalog,catalogNotice} from "../lib/pilot/catalog";
import {run} from "../lib/pilot/run";
import {simulated} from "./catalog-provider";

test("[#483 RD-01] [#483 RD-02] R-1 S-3 X-8 D-7 T-33 T-73 T-74 Five offers via one test account, signed notices out of order, pickup and refund",async()=>{
 const db=new PGlite();
 const fake=simulated(true);
 const env={HELLODROP_ENV:"staging",HELLODROP_STAGING:"1",LIVE_PAYMENTS:"off",HD_PILOT:"1",
   HD_STRIPE_TEST:"1",HELLODROP_ALLOW_SMS:"false",HD_TEST_WEBHOOK:fake.fixture.secret,
   STRIPE_SECRET_KEY:["sk","test","offline"].join("_"),HD_CATALOG_TEST:"1"};
 const request:typeof fetch=async(url,opts)=>{
    const u=new URL(String(url));
    assert.equal(u.origin,"https://api.stripe.com");
    return fake.fixture.respond(u.pathname+u.search,opts?.method??"GET",
      new URLSearchParams(String(opts?.body??"")),new Headers(opts?.headers).get("Idempotency-Key"));
 };
 let now=Date.now();const clock=()=>now;
 const founder=randomUUID(),owner=randomUUID();
 const query=async(sql:string,...args:unknown[])=>(await db.query(sql,args)).rows;
 const role=(who:string)=>db.exec("RESET ROLE;SET ROLE "+who);
 try{
  const {store,draft}=await differentOffer(db,"2099-01-16",true);
  for(const name of ["010_archive","011_catalog"])await db.exec("BEGIN;"+migration(name+".up")+"\nCOMMIT;");
  for(let i=0;i<5;i++){
    const key=randomUUID();
    await role("hd_studio_app");
    await store.save({id:key,revision:0,draft:{...draft,price:String(25+i),name:"Garden Tray "+i}});
    await query("select hd_studio.request_review($1,1)",key);
    await role("hd_run_app");await query("select hd_studio.accept_review($1,1,$2)",key,owner);
    await role("hd_studio_app");await query("select hd_studio.publish_review($1,1,$2)",key,founder);
  }
  await role("hd_run_app");
  const offers=await catalog(db);
  assert.equal(offers.filter(o=>o.selling).length,5);
  const actor={studioRun:true,rehearsal:true,stripe:true};
  const customer={role:"customer" as const,buyer:"2025550123",...actor};
  const staff={role:"restaurant" as const,buyer:"",...actor};
  const held=await Promise.all(offers.map(async option=>{
    const {version,store}=option;
    const price=Number((await option.source.read()).terms.price)*100;
    const expected=price+Math.round(price*.0825);
    const provider=await option.payments(env,request,clock);
    const claim=await run(store,customer,{action:"hold",phone:customer.buyer,version,units:1},clock);
    assert.ok("own" in claim&&claim.own&&!claim.receipt);
    const id=claim.own.id;
    assert.match((await provider.sync(id,customer.buyer))!,/^https:\/\/checkout.stripe.com/);
    return {id,provider,store,version,expected};
  }));
  assert.equal(fake.sessions.size,5);
  now+=5000;
  const notices=held.map(o=>fake.confirm(o.id,now,"2024-06-20")());
  await assert.rejects(catalogNotice(db,env,notices[0][0],"bad",request,clock));
  await assert.rejects(held[0].provider.receive(...notices[1]),/Unmatched/);
  await assert.rejects(async()=>offers[0].payments({...env,HD_STUDIO_RUN:"other"},request,clock));
  for(const i of [3,4,1,3,0]){
    await catalogNotice(db,env,...notices[i],request,clock);
  }
  await held[2].provider.sync(held[2].id,customer.buyer);
  const codes=new Set<string>();
  for(const [i,item] of held.entries()){
    const {id,provider,store,version,expected}=item;
    const paid=await run(store,customer,{action:"offer"},clock);
    assert.ok("receipt" in paid&&paid.receipt&&"total" in paid.receipt&&paid.receipt.pickupCode);
    assert.equal(paid.receipt.total,expected);
    const code=paid.receipt.pickupCode;
    codes.add(code);
    const scan=()=>run(store,staff,{action:"check",method:"code",code,simulatePickup:true},clock);
    const found=await scan();assert.ok("id" in found&&found.id===id);
    if(!i){
      const ok=await run(store,{...staff,handover:true},{action:"redeem",id,method:"code",simulatePickup:true},clock);
      assert.ok("used" in ok&&ok.used);
      assert.ok("error" in await scan());
    }
    if(i===1){
      const refund=()=>run(store,{role:"studio",buyer:"",...actor},{action:"refund",version,id},clock);
      const attempts=await Promise.all([refund(),refund()]);
      assert.equal(attempts.filter(a=>!("error" in a)).length,1);
      await provider.sync(id);await provider.sync(id);
      assert.deepEqual(fake.refunds,[expected]);
      assert.deepEqual(await scan(),{error:"refunded"});
    }
    const items=(await store.load()).batch.orders;
    assert.equal(items.length,1);assert.equal(items[0].id,id);
    assert.equal(!!items[0].refund,i===1);assert.equal(!!items[0].used,i===0);
  }
  assert.equal(codes.size,5);
 }finally{await db.close();}
});
