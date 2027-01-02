import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {practiceShare,shortName} from "../../lib/creators/short-link";
import {creatorChoice} from "../../lib/pilot/creator-choice";
import {validateCampaign} from "../../lib/pilot/source-links";
import type {Batch} from "../../lib/pilot/run";

const sign=(s:string)=>createHash("sha256").update(s).digest("hex");
const offer=(rev:number,opened=10,start=100)=>({city:"Frisco",batch:{
  version:"12345678-1234-1234-1234-123456789abc:"+rev,opened,pickupSlot:{start,end:start+10},
  leadMinutes:0,quantity:2,orders:[],practice:{name:"Tray"},distribution:{maya:{approved:1,opens:0}}
} as unknown as Batch});
test("[#552 RD-01] [#552 RD-05] [#552 RD-06] D-1 T-73 creator names and staging disclosure",()=>{
  for(const name of ["x","ab","a".repeat(21),"a b"," maya","maya/","STUDIO","Api","pickup","alerts","terms","privacy","restaurants","admin","creators"])assert.equal(shortName(name),undefined);
  assert.equal(shortName("P7A"),"p7a");
  assert.equal(practiceShare("PRIYA")?.link,"https://staging-site.hellodrop.ai/r/priya");
  assert.match(practiceShare("PRIYA")!.caption,/I earn a little/);
});
test("[#552 RD-02] [#552 RD-04] D-1 T-73 signing, revocation and neutral fallback",()=>{
  const item=offer(1);
  const visit=(name:string)=>creatorChoice(name,[item],20,sign);
  const first=visit("MAYA");
  if(first.kind!=="redirect")throw Error("expected redirect");
  const token=first.path.split("?hdsrc=")[1];
  assert.deepEqual(validateCampaign(item.batch,token,20,sign)?.source,{kind:"influencer",creatorId:"maya"});
  assert.equal(validateCampaign(offer(2).batch,token,20,sign),undefined);
  item.batch.distribution!.maya!.suspended=19;
  assert.equal(validateCampaign(item.batch,token,20,sign),undefined);
  for(const name of ["maya","unknown","admin","leo"])assert.deepEqual(visit(name),{kind:"redirect",path:"/"});
});
test("[#552 RD-03] D-1 T-73 scheduled, open, multiple and ended choices",()=>{
  const pick=(now:number)=>creatorChoice("maya",[offer(1),offer(2,50,120)],now,sign);
  for(const [time,rev] of [[5,1],[10,1],[100,2]]){
    const result=pick(time);
    assert.ok(result.kind==="redirect"&&result.path.includes("-"+rev+"?hdsrc="));
  }
  const two=pick(50);
  assert.ok(two.kind==="list"&&two.items.length===2);
  assert.deepEqual(pick(120),{kind:"redirect",path:"/alerts"});
});

test("[#552 RD-03] D-1 T-73 short links avoid unavailable stock without creating holds",()=>{
  const full=offer(1),next=offer(2,50,120);
  const paid={id:"paid",buyer:"test-buyer",phone:"",units:2,expires:30,paid:11};
  full.batch.orders=[paid];
  const choose=(now:number)=>creatorChoice("maya",[full,next],now,sign);
  const before=JSON.stringify(full.batch);
  for(const now of [20,50]){
    const result=choose(now);
    assert.ok(result.kind==="redirect"&&result.path.includes("-2?hdsrc="));
  }
  assert.deepEqual(creatorChoice("maya",[full],20,sign),{kind:"redirect",path:"/alerts"});
  assert.equal(JSON.stringify(full.batch),before);
  full.batch.orders=[{...paid,paid:undefined,expires:30}];
  assert.ok(creatorChoice("maya",[full],20,sign).kind==="redirect");
  assert.deepEqual(creatorChoice("maya",[full],20,sign),{kind:"redirect",path:"/alerts"});
  const afterExpiry=creatorChoice("maya",[full],30,sign);
  assert.ok(afterExpiry.kind==="redirect"&&afterExpiry.path.includes("-1?hdsrc="));
  full.batch.orders=[{...paid,refund:21}];
  const refunded=creatorChoice("maya",[full],22,sign);
  assert.ok(refunded.kind==="redirect"&&refunded.path.includes("-1?hdsrc="));
});
