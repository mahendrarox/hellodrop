import {test} from "node:test";
import assert from "node:assert/strict";
import {createHmac,randomBytes} from "node:crypto";
import {PGlite} from "@electric-sql/pglite";
import {differentOffer} from "../approved-offer-fixture";
import {migration} from "../connected-fixture";
import {studioRun} from "../../lib/pilot/studio-run";
import {run,type Batch} from "../../lib/pilot/run";
import {campaigns,validateCampaign,rememberArrival,heldCredit} from "../../lib/pilot/source-links";
import {initial} from "../../lib/pilot/run";
import {reportingSourceAtHold} from "../../lib/creators/reporting-source";
import {testStatement} from "../../lib/pilot/test-statement";

test("[#527 RD-01] [#527 RD-02] [#527 RD-03] A-7 A-8 E-1 E-9 C-13 T-59 T-63 T-107 T-108 T-122 signed sources survive restart and reconcile mixed-touch pickups",async()=>{
  const db=new PGlite();
  try{
    const {id,open,draft}=await differentOffer(db,"2099-01-16",false,{
      newPay:"fixed",newRate:"1.50",returningPay:"percent",returningRate:"2.50"
    });
    await open();
    await db.exec("BEGIN;"+migration("016_test_sources.up")+"COMMIT;");
    const version=id+":3",buyer="a".repeat(64),now=Date.now(),secret=randomBytes(32);
    const sign=(body:string)=>createHmac("sha256",secret).update(body).digest("hex");
    await db.query("UPDATE hd_studio.test_run SET state=state||$1::jsonb WHERE drop_id=$2 AND revision=3",[
      JSON.stringify({distribution:{maya:{approved:now-1,opens:0}},attributionPolicy:{
        version,identities:{[buyer]:"test:guest"}
      }}),id]);
    await db.exec("SET ROLE hd_run_app");
    const store=(buy=false)=>studioRun(db,{id,revision:3}).store(buy);
    const load=async()=>(await store().load()).batch;
    const first=await load(),tags=campaigns(first,now,sign);
    const creator=tags.find(t=>t.source.kind==="influencer")!.token;
    const story=tags.find(t=>t.source.kind==="restaurant-social"&&t.source.placement==="instagram-story")!.token;
    assert.equal(new Set(tags.map(t=>t.token)).size,8);
    assert.equal(validateCampaign({...first,version:id+":4"},creator,now,sign),undefined);
    assert.equal(validateCampaign(first,"x"+story.slice(1),now,sign),undefined);
    assert.equal(validateCampaign({...first,distribution:{}},creator,now,sign),undefined);
    const actor={role:"customer" as const,studioRun:true,rehearsal:true,buyer};
    let time=now;
    const visit=async(token:string)=>{
      const reportingArrival=validateCampaign(await load(),token,++time,sign);
      await run(store(),{...actor,reportingArrival},{action:"offer",version},()=>time);
    };
    await visit(creator);await visit(story);await visit(creator);
    const hold=await run(store(true),actor,{action:"hold",version,phone:"2145550188",units:1},()=>++time);
    assert.ok("own" in hold&&hold.own);
    const orderId=hold.own.id,held=await store().load();
    assert.equal(held.batch.orders[0].reportingSource?.kind,"influencer");
    assert.equal(held.batch.orders[0].testCredit?.creator,"maya");
    held.batch.orders[0].reportingSource={kind:"hellodrop"};
    await assert.rejects(store(true).save(held.batch,held.revision),/attribution changed/);
    await visit(tags.find(t=>t.source.kind==="hellodrop")!.token);
    const complete={action:"complete",version,id:orderId};
    await run(store(true),actor,complete,()=>++time);
    await run(store(true),actor,complete,()=>++time);
    assert.equal(testStatement(await load(),draft,time).status,"pending");
    const staff={role:"restaurant" as const,buyer:"staff",studioRun:true,rehearsal:true,handover:true};
    await run(store(),staff,{action:"redeem",id:orderId,simulatePickup:true},()=>++time);
    const batch=await load();
    function statement(b:Batch){
      const out=testStatement(b,draft,time);
      assert.ok(out.status==="calculated");
      return out.result;
    }
    const result=statement(batch);
    assert.equal(result.expected.payments,2923);
    assert.equal(result.expected.influencer,150);
    assert.equal(result.difference,0);
    assert.equal(testStatement(batch,draft,time).report.bySource.influencer.redemptions,1);
    const returning={...batch,attributionPolicy:{...batch.attributionPolicy!,priorCustomers:["test:guest"]}};
    assert.equal(statement(returning).expected.influencer,68);
    const changed=(fields:Partial<Batch["orders"][number]>)=>({...batch,orders:[{...batch.orders[0],...fields}]});
    assert.equal(testStatement(changed({verifiedCustomer:undefined}),draft,time).status,"pending");
    assert.equal(statement(changed({testCredit:undefined})).expected.influencer,0);
    assert.equal(statement(changed({verifiedCustomer:"test:maya"})).expected.influencer,0);
    assert.equal(statement(changed({refund:time})).expected.influencer,0);
    assert.equal(statement(changed({refund:time,customerRefund:{at:time,total:2923,tax:223}})).expected.refunds,2923);
    assert.equal(statement({...batch,distribution:{maya:{approved:now-1,opens:0,suspended:time}}}).expected.influencer,0);
    const duplicate={...batch.orders[0],id:"duplicate",buyer:"second"};
    assert.equal(statement({...batch,orders:[...batch.orders,duplicate]}).expected.influencer,150);
    assert.throws(()=>statement({...batch,orders:[...batch.orders,{...duplicate,buyer}]}),/Conflicting visit/);
    const unused=testStatement(changed({used:undefined}),draft,batch.pickupSlot!.end);
    assert.ok(unused.status==="calculated"&&unused.result.expected.influencer===0);
    await db.exec("RESET ROLE;"+migration("016_test_sources.down"));
  }finally{await db.close();}
});

test("[#527 RD-01] [#527 RD-02] A-2 A-7 A-8 T-59 T-107 genuine later openings renew source without reviving spent or reserved arrivals",()=>{
  const version="sample:1",start=1800000000000,day=86400000,buyer="browser";
  const sign=(body:string)=>createHmac("sha256","synthetic").update(body).digest("hex");
  const make=():Batch=>({...initial(),version,distribution:{maya:{approved:start-1,opens:0}}});
  const tags=campaigns(make(),start,sign);
  const maya=tags.find(t=>t.source.kind==="influencer")!.token;
  const story=tags.find(t=>t.source.kind==="restaurant-social"&&t.source.placement==="instagram-story")!.token;
  function visit(b:Batch,token:string,at:number){
    const arrival=validateCampaign(b,token,at,sign)!;
    rememberArrival(b,buyer,arrival,at);
    return arrival;
  }
  const b=make();
  const original=visit(b,maya,start);
  const first=heldCredit(b,buyer,start)!;
  visit(b,maya,start+1000);
  assert.deepEqual(heldCredit(b,buyer,start+1000),first);
  b.orders.push({buyer,id:"reserved",testCredit:first} as Batch["orders"][number]);
  visit(b,maya,start+2000);
  assert.equal(heldCredit(b,buyer,start+2000),undefined);
  visit(b,maya,start+25*3600000);
  const renewed=heldCredit(b,buyer,start+25*3600000)!;
  assert.ok(renewed);
  assert.notEqual(renewed.eventId,first.eventId);
  assert.equal(renewed.at,start+25*3600000);
  assert.equal(reportingSourceAtHold(version,b.sourceVisits?.[buyer].last,renewed.at).kind,"influencer");
  assert.equal(heldCredit(b,buyer,renewed.at+day),undefined);
  const social=make();
  visit(social,story,start);visit(social,story,start+30*3600000);
  assert.equal(reportingSourceAtHold(version,social.sourceVisits?.[buyer].last,start+30*3600000).kind,"restaurant-social");
  assert.equal(heldCredit(social,buyer,start+30*3600000),undefined);
  const mixed=make();
  const replay=visit(mixed,maya,start);
  visit(mixed,story,start+1000);
  rememberArrival(mixed,buyer,replay,start+1001);
  assert.equal(mixed.sourceVisits?.[buyer].last.source.kind,"restaurant-social");
  const oldCredit=heldCredit(mixed,buyer,start+1001)!;
  visit(mixed,maya,start+2000);
  assert.equal(mixed.sourceVisits?.[buyer].last.source.kind,"influencer");
  assert.notEqual(heldCredit(mixed,buyer,start+2000)?.eventId,oldCredit.eventId);
  assert.equal(mixed.sourceVisits?.[buyer].seen.length,3);
  rememberArrival(b,buyer,original,renewed.at);
  assert.deepEqual(heldCredit(b,buyer,renewed.at),renewed);
});
