import {test} from "node:test";
import assert from "node:assert/strict";
import {latestReportingArrival,reportingSourceAtHold,summarizeOrderSources,type ReportingArrival} from "../../lib/creators/reporting-source";
import {initial,run,type Actor,type Batch,type Input,type Store} from "../../lib/pilot/run";
import {simulatedOrderSourceReport} from "../../lib/pilot/order-source-report";

const at=1800000000000,day=86400000,version="sample:1";
const social:ReportingArrival={version,eventId:"a",at,source:{kind:"restaurant-social",placement:"instagram-story"}};
const creator:ReportingArrival={version,eventId:"b",at:at+1,source:{kind:"influencer",creatorId:"maya"}};
test("[#527 RD-01] A-2 A-7 A-8 F-23 T-55 T-59 reporting source precedence is independent of creator fee and direct visits",()=>{
  const latest=latestReportingArrival(version,social,creator);
  assert.deepEqual(latest,creator);
  assert.deepEqual(latestReportingArrival(version,latest,undefined),creator);
  assert.deepEqual(latestReportingArrival(version,latest,social),creator);
  assert.deepEqual(latestReportingArrival(version,latest,{...creator,at:at+100}),creator);
  assert.deepEqual(latestReportingArrival(version,latest,{...social,version:"sample:2",at:at+100}),creator);
  assert.deepEqual(reportingSourceAtHold(version,latest,at+day),creator.source);
  assert.deepEqual(reportingSourceAtHold(version,latest,at+day+1),{kind:"direct-unknown"});
  assert.deepEqual(reportingSourceAtHold("sample:2",latest,at+2),{kind:"direct-unknown"});
  assert.deepEqual(reportingSourceAtHold(version,latest,at),{kind:"direct-unknown"});
});
test("[#527 RD-03] K-26 R-2 F-23 T-122 reconcile distinct orders, tax-inclusive gross, refunds and pickup by source",()=>{
  const a={id:"a",version,source:social.source,grossCents:3200,refundCents:0,redeemed:true};
  const b={id:"b",version,source:creator.source,grossCents:6400,refundCents:6400,redeemed:false};
  const c={id:"c",version,source:{kind:"hellodrop"},grossCents:3200,refundCents:0,redeemed:false};
  const d={id:"d",version,grossCents:3200,refundCents:0,redeemed:true};
  const r=summarizeOrderSources(version,[a,b,c,d,a,{...a,version:"sample:2"}]);
  assert.deepEqual(r.totals,{paidOrders:4,grossCents:16000,refundCents:6400,redemptions:2});
  assert.equal(r.bySource["restaurant-social"].paidOrders,1);
  assert.equal(r.bySource.influencer.refundCents,6400);
  assert.equal(r.bySource.hellodrop.paidOrders,1);
  assert.equal(r.bySource["direct-unknown"].redemptions,1);
  assert.equal(r.restaurantPlacements.find(p=>p.placement==="instagram-story")?.grossCents,3200);
  for(const field of ["paidOrders","grossCents","refundCents","redemptions"] as const)
    assert.equal(Object.values(r.bySource).reduce((n,row)=>n+row[field],0),r.totals[field]);
  assert.throws(()=>summarizeOrderSources(version,[a,{...a,refundCents:1}]),/Conflicting/);
  assert.throws(()=>summarizeOrderSources(version,[{...a,refundCents:3201}]),/Invalid/);
});
test("[#527 RD-01] [#527 RD-03] A-8 T-59 T-122 synthetic hold stamps source once; payment retries and refunds reconcile",async()=>{
  let now=at+2,rev=0;
  let batch:Batch={...initial(),version,quantity:20,opened:at-60000,pickupSlot:{start:at+6*3600000,end:at+8*3600000},
    practice:{price:3200,tax:{rate:825,mode:"included"},limit:2,name:"Tray",seller:"Sample",address:"Test",
      unit:"tray",plural:"trays",feeds:4,contents:"Rice",contains:[],poster:"",video:""}};
  const store:Store={load:async()=>({batch:structuredClone(batch),revision:rev}),save:async(b,expected)=>{
    if(expected!==rev)return false;batch=structuredClone(b);rev++;return true;
  }};
  const actor:Actor={role:"customer",buyer:"browser",studioRun:true,rehearsal:true,reportingArrival:social,customerCancellation:true};
  const send=(a:Actor,input:Input)=>run(store,a,input,()=>now);
  await send({...actor,reportingArrival:{...social,eventId:"a".repeat(64)}},{action:"offer",version});
  const held=await send(actor,{action:"hold",version,phone:"2025550101",units:1});
  assert.ok("own" in held&&held.own);
  const id=held.own.id;
  assert.deepEqual(batch.orders[0].reportingSource,social.source);
  assert.equal(simulatedOrderSourceReport(batch).totals.paidOrders,0);
  now++;
  const other={...actor,reportingArrival:creator};
  await send(other,{action:"complete",version,id});
  await send(other,{action:"complete",version,id});
  assert.deepEqual(batch.orders[0].reportingSource,social.source);
  assert.equal(batch.orders[0].fee,undefined);
  assert.equal(simulatedOrderSourceReport(batch).bySource["restaurant-social"].grossCents,3200);
  now++;
  const refund=await send(other,{action:"customer-cancel",version,id});
  assert.ok("customerCancellation" in refund);
  await send(other,{action:"customer-cancel",version,id});
  const r=simulatedOrderSourceReport(batch);
  assert.deepEqual(r.totals,{paidOrders:1,grossCents:3200,refundCents:3200,redemptions:0});
  assert.equal(r.bySource["restaurant-social"].refundCents,3200);
});
