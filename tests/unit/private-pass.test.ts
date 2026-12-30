import {test} from "node:test";
import assert from "node:assert/strict";
import {randomBytes,randomUUID} from "node:crypto";
import {readFileSync} from "node:fs";
import {openPass,passToken} from "../../lib/pilot/saved-pass";
import {initial,type Order,type Batch} from "../../lib/pilot/run";

function fixture(){
  const key=randomBytes(32).toString("hex");
  const host="staging-site.hellodrop.ai";
  const o:Order={id:randomUUID(),buyer:"private",units:1,phone:"+12145550100",expires:20,paid:10,code:"ABCDEF123456",pickupCode:"1209"};
  const b:Batch={...initial(),version:randomUUID()+":1",pickupSlot:{start:50,end:100},orders:[o,{...o,id:randomUUID(),code:"123456ABCDEF",pickupCode:"9999"}],
    practice:{name:"Tray",seller:"Test",address:"Here",contents:"Curry",contains:[],price:1000,unit:"tray",plural:"trays",limit:2,feeds:4,tax:{rate:0,mode:"included"},video:"",poster:""}};
  const token=passToken(key,host,b.version,o);
  return {b,o,host,token,key,read:(t=token)=>openPass(b,t,key,host,40)};
}

test("[#498 RD-01] X-6 PX-1 PX-4 T-34 T-109 One pass with a private capability, never a code or phone lookup",()=>{
  const {b,o,host,token,key,read}=fixture();
  const old=structuredClone(b);
  assert.equal(read()?.pickup,o.pickupCode);
  assert.equal(read()?.reference,o.id.slice(-8));
  assert.deepEqual(b,old);
  for(const invalid of [o.id,o.phone,o.pickupCode!,o.code!,o.id.slice(-8),token+"a",""])assert.equal(read(invalid),undefined);
  assert.equal(openPass(b,token,key,host+"-other",40),undefined);
  assert.ok(!token.includes(o.id)&&!token.includes(o.phone));
  assert.doesNotMatch(JSON.stringify(read()),/private|phone|buyer|123456ABCDEF/);
  b.version+="2";assert.equal(read(),undefined);
});
test("[#498 RD-02] C-13 X-6 PX-1 T-33 T-34 Pickup, expiry, cancellation and refunds discard all collection credentials",()=>{
  const {read,o,b}=fixture();
  o.used=34;assert.deepEqual(read(),{status:"Picked up"});
  o.refund=35;assert.deepEqual(read(),{status:"Refunded"});
  delete o.used;delete o.refund;o.stripe={refundDue:true};assert.deepEqual(read(),{status:"Refund pending"});
  delete o.stripe;b.cancelled=22;assert.deepEqual(read(),{status:"Cancelled"});
  delete b.cancelled;b.pickupSlot!.end=30;assert.deepEqual(read(),{status:"Pickup ended"});
  delete o.paid;assert.equal(read(),undefined);
});
test("[#498 RD-03] X-12 PX-2 T-74 [#498 RD-04] SH-12 SH-13 SH-14 T-68 Recovery stays reachable and pickup stays specific",()=>{
  const guide=readFileSync("app/p1a-preview/market-guide.tsx","utf8");
  assert.match(guide,/href="\/passes">Find a pass from Instagram/);
  const {read}=fixture();
  assert.equal(read()?.status,"Paid");
  const shown=read();
  assert.ok(shown&&"instructions" in shown);
  assert.deepEqual([shown.window,shown.instructions,shown.seating],["Pickup","Show this code at pickup",undefined]);
  assert.doesNotMatch(readFileSync("app/saved-pass/route.ts","utf8"),/dine in/i);
});
