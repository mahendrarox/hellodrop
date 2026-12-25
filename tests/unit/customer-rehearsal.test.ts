import {test} from "node:test";
import assert from "node:assert/strict";
import {allocatePickupCode,checkPickupCode,pickupCodeFor} from "../../lib/pilot/pickup-code";
import {customerRehearsal} from "../../lib/pilot/customer-rehearsal";
import {initial,run,day,type Batch,type Actor,type Store,type Input} from "../../lib/pilot/run";

function fixture(batch:Batch=initial()){
  let state={batch,revision:0},now=1800000000000;
  const store:Store={async load(){return structuredClone(state)},async save(next,rev){if(rev!==state.revision)return false;state=structuredClone({batch:next,revision:rev+1});return true;}};
  const send=(role:Actor["role"],action:string,args:Partial<Input>={},buyer="buyer",extra:Partial<Actor>={})=>run(store,{role,buyer,rehearsal:true,...extra},{action,version:state.batch.version,...args},()=>now);
  const paid=async(buyer="buyer",phone="2025550100")=>{
    await send("customer","offer",{},buyer);
    await send("customer","hold",{units:1,phone},buyer);
    const o=state.batch.orders.at(-1)!;
    await send("customer","complete",{id:o.id},buyer);
    return structuredClone(state.batch.orders.find(x=>x.id===o.id)!);
  };
  return {send,paid,b:()=>state.batch,advance:(n:number)=>now+=n,now:()=>now};
}
test("[#443 RD-01] [#443 RD-02] K-14 K-16 NF-13 random four-digit Damm codes reject substitutions and transpositions",()=>{
  const codes=Array.from({length:1000},(_,n)=>pickupCodeFor(n));
  assert.equal(new Set(codes).size,1000);
  for(const c of codes){
    assert.ok(checkPickupCode(c));
    for(let i=0;i<4;i++)for(let n=0;n<10;n++)if(String(n)!==c[i])assert.equal(checkPickupCode(c.slice(0,i)+n+c.slice(i+1)),false);
    for(let i=0;i<3;i++)if(c[i]!==c[i+1])assert.equal(checkPickupCode(c.slice(0,i)+c[i+1]+c[i]+c.slice(i+2)),false);
  }
  assert.equal(allocatePickupCode(new Set(codes)),undefined);
  assert.equal(allocatePickupCode(new Set(codes.slice(1))),codes[0]);
});
test("[#443 RD-01] [#443 RD-02] [#443 RD-05] T-26 T-42 T-63 T-65 reset retains old passes and only one staff handover",async()=>{
  const f=fixture();
  const first=await f.paid();
  assert.ok(first.pickupCode&&checkPickupCode(first.pickupCode));
  await f.send("customer","reset");
  assert.deepEqual(f.b().orders[0],first);
  const other=await f.paid("buyer","2025550101");
  assert.notEqual(other.pickupCode,first.pickupCode);
  const offer=await f.send("customer","offer");
  assert.ok("receipt" in offer&&offer.receipt&&"pickupCode" in offer.receipt&&offer.receipt.pickupCode===other.pickupCode);
  assert.ok("previousPasses" in offer&&offer.previousPasses?.some(p=>p?.code===first.code));
  const outside=await f.send("restaurant","check",{method:"code",code:first.pickupCode});
  assert.deepEqual(outside,{error:"window"});
  const found=await f.send("restaurant","check",{method:"code",code:first.pickupCode,simulatePickup:true});
  assert.ok("id" in found&&found.id===first.id);
  const direct=await f.send("restaurant","redeem",{method:"code",code:first.pickupCode,simulatePickup:true});
  assert.deepEqual(direct,{error:"access"});
  const attempts=await Promise.all(Array.from({length:2},()=>f.send("restaurant","redeem",{method:"code",id:first.id,simulatePickup:true},"staff",{handover:true})));
  assert.equal(attempts.filter(x=>"error" in x).length,1);
  assert.ok(f.b().orders[0].used);
  const refused=await f.send("customer","redeem",{id:other.id});
  assert.deepEqual(refused,{error:"access"});
  assert.equal(f.b().orders[1].used,undefined);
});
test("[#443 RD-02] NF-13 T-63 shared wrong attempt limit across keypad, scan and phone, recovery after a minute",async()=>{
  const f=fixture(),p=await f.paid();
  for(const args of [{method:"code",code:"1111"},{method:"scan",code:"not a pass"},{method:"phone",phone:"2025550199"},{method:"legacy",code:"DOESNOTEXIST"},{method:"code",code:"9999"}] as Partial<Input>[]){
    const r=await f.send("restaurant","check",{...args,simulatePickup:true});assert.deepEqual(r,{error:"invalid"});
  }
  assert.deepEqual(await f.send("restaurant","check",{method:"code",code:p.pickupCode,simulatePickup:true}),{error:"rate"});
  f.advance(60001);
  const phone=await f.send("restaurant","check",{method:"phone",phone:p.phone,simulatePickup:true});
  assert.ok("matches" in phone&&phone.matches?.length===1);
});
test("[#443 RD-05] D-17 T-20 T-26 renew on visit without changing previous order or pass, no live/test provider renewal",async()=>{
  const f=fixture(),p=await f.paid(),old=structuredClone(f.b());
  f.advance(old.pickupSlot!.start-4*3600000-f.now()-23*3600000);
  const offer=await f.send("customer","offer");
  assert.ok("claimWindow" in offer&&offer.claimWindow&&offer.claimWindow.closesAt-f.now()>=day);
  assert.equal(f.b().history?.[0].version,old.version);
  assert.deepEqual(f.b().history?.[0].orders[0],p);
  assert.notEqual(f.b().version,old.version);
  const previous=await f.send("restaurant","check",{method:"scan",code:p.code,simulatePickup:true});
  assert.ok("id" in previous&&previous.id===p.id);
  const paused=fixture({...initial(),paused:true});
  await paused.send("customer","offer");assert.equal(paused.b().version,"empty");
  const guarded=fixture();
  await guarded.send("customer","offer",{},"buyer",{stripe:true});assert.equal(guarded.b().version,"empty");
  assert.equal(customerRehearsal({HD_CUSTOMER_REHEARSAL_V2:"1",HD_PILOT:"1",LIVE_PAYMENTS:"on"},"staging-site.hellodrop.ai"),false);
});
test("[#443 RD-02] [#443 RD-05] legacy paid pass continues to work without allocating a replacement code",async()=>{
  const f=fixture();
  await f.send("customer","offer");
  await f.send("customer","hold",{units:1,phone:"2025550105"},"legacy",{rehearsal:false});
  const id=f.b().orders[0].id;
  await f.send("customer","complete",{id},"legacy",{rehearsal:false});
  const old=structuredClone(f.b().orders[0]);
  assert.equal(old.pickupCode,undefined);
  const result=await f.send("restaurant","check",{method:"legacy",code:old.code,simulatePickup:true});
  assert.ok("id" in result&&result.id===id);
  assert.deepEqual(f.b().orders[0],old);
});
test("[#443 RD-05] D-17 T-20 customer never replaces a short-window Studio-published run; pin permits only ended synthetic seed",async()=>{
  const f=fixture();
  const draft=await f.send("studio","draft",{quantity:17,leadMinutes:120});
  assert.ok(!("error" in draft));
  await f.send("restaurant","confirm");
  await f.send("studio","publish");
  const old=structuredClone(f.b());
  const offer=await f.send("customer","offer",{},"buyer",{fixtureBootstrapVersion:old.version});
  assert.ok("claimWindow" in offer&&offer.claimWindow);
  assert.deepEqual(f.b(),old);
  f.advance(day+1);
  await f.send("customer","offer",{},"buyer",{fixtureBootstrapVersion:"a".repeat(32)});
  assert.deepEqual(f.b(),old);
  await f.send("customer","offer",{},"buyer",{fixtureBootstrapVersion:old.version});
  assert.notEqual(f.b().version,old.version);
  assert.deepEqual(f.b().history?.[0],old);
  assert.ok(f.b().audit.some(e=>e.action==="synthetic-renewal"&&e.version===f.b().version));
});
test("[#443 RD-01] [#443 RD-05] T-26 prior test passes use bounded pages without changing or losing original orders",async()=>{
  const f=fixture(),orders=[];
  for(let i=0;i<7;i++){
    orders.push(await f.paid("buyer","20255501"+String(i).padStart(2,"0")));
    await f.send("customer","reset");
    f.advance(10);
  }
  const first=await f.send("customer","offer");
  assert.ok("previousPasses" in first&&first.previousPasses?.length===5&&first.previousHasMore&&first.previousPage===0);
  const next=await f.send("customer","offer",{historyPage:1});
  assert.ok("previousPasses" in next&&next.previousPasses?.length===2&&!next.previousHasMore&&next.previousPage===1);
  assert.deepEqual(new Set([...first.previousPasses,...next.previousPasses].map(p=>p.code)),new Set(orders.map(p=>p.code)));
  assert.deepEqual(f.b().orders,orders);
  const bounded=await f.send("customer","offer",{historyPage:Number.MAX_SAFE_INTEGER});
  assert.ok("previousPage" in bounded&&bounded.previousPage===1);
});
test("[#443 RD-02] [#443 RD-05] K-14 T-63 codes remain reserved during the previous pickup lookup grace period",async()=>{
  const now=1800000000000;
  const old:Batch={...initial(),version:"a".repeat(32),quantity:25,confirmed:now-2*day,opened:now-2*day,
    pickupSlot:{start:now-7200001,end:now-1},orders:Array.from({length:999},(_,i)=>({
      id:"old-"+i,buyer:"old-"+i,phone:"+12025550100",units:1,expires:now-day,paid:now-day,
      code:i.toString(16).padStart(12,"0").toUpperCase(),pickupCode:pickupCodeFor(i)
    }))};
  const f=fixture(old);
  await f.send("customer","offer",{},"buyer",{fixtureBootstrapVersion:old.version});
  assert.notEqual(f.b().version,old.version);
  const next=await f.paid();
  assert.equal(next.pickupCode,pickupCodeFor(999));
  assert.deepEqual(f.b().history?.[0].orders,old.orders);
  const prior=await f.send("restaurant","check",{method:"code",code:pickupCodeFor(0),simulatePickup:true});
  assert.deepEqual(prior,{error:"window"});
  const found=await f.send("restaurant","check",{method:"code",code:next.pickupCode,simulatePickup:true});
  assert.ok("id" in found&&found.id===next.id);
  assert.equal(f.b().misses.length,0);
});
test("[#443 RD-05] D-17 T-20 a customer cannot seize an empty Studio restart",async()=>{
  const f=fixture();
  await f.paid();
  f.advance(3*day);
  const restarted=await f.send("studio","restart");
  assert.ok(!("error" in restarted));
  assert.equal(f.b().quantity,0);
  const original=structuredClone(f.b());
  await f.send("customer","offer");
  assert.deepEqual(f.b(),original);
  const draft=await f.send("studio","draft",{quantity:17,leadMinutes:120});
  assert.ok(!("error" in draft));
});
test("[#443 RD-05] D-17 T-20 T-26 expired unpaid holds release capacity without deleting paid receipts",async()=>{
  const f=fixture(),paid=await f.paid("paid","2025550101");
  for(let i=0;i<55;i++){
    await f.send("customer","offer");
    const hold=await f.send("customer","hold",{units:1,phone:"2025550100"});
    assert.ok("own" in hold&&hold.own);
    f.advance(300001);
  }
  await f.send("customer","offer");
  const orders=[...(f.b().history??[]).flatMap(r=>r.orders),...f.b().orders];
  assert.deepEqual(orders,[paid]);
});
test("[#443 RD-05] D-17 T-20 renewal guard reports storage and preserves every prior paid order",async()=>{
  const prepared=fixture(),paid=await prepared.paid();
  const batch=structuredClone(prepared.b());
  batch.history=[{...initial(),version:"historic",audit:[{at:prepared.now(),role:"studio",action:"x".repeat(800001),version:"historic",quantity:0}]}];
  const f=fixture(batch);
  f.advance(2*day);
  const before=structuredClone(f.b());
  const offer=await f.send("customer","offer");
  assert.ok("renewalBlocked" in offer&&offer.renewalBlocked==="storage"&&offer.closed);
  assert.deepEqual(f.b(),before);
  const archived=[...(f.b().history??[]).flatMap(r=>r.orders),...f.b().orders];
  assert.deepEqual(archived,[paid]);
  assert.deepEqual(await f.send("customer","hold",{units:1,phone:"2025550103"},"another"),{error:"fixture-storage"});
});
test("[#443 RD-05] D-17 T-20 unsettled creator earnings block renewal until operator records them",async()=>{
  const prepared=fixture(),paid=await prepared.paid();
  const batch=structuredClone(prepared.b());
  batch.orders[0].visit={id:"synthetic-visit",at:prepared.now(),creator:"maya",review:false};
  batch.orders[0].used=prepared.now();
  const f=fixture(batch);
  f.advance(2*day);
  const before=structuredClone(f.b());
  const offer=await f.send("customer","offer");
  assert.ok("renewalBlocked" in offer&&offer.renewalBlocked==="earnings");
  assert.deepEqual(f.b(),before);
  assert.ok(!("error" in await f.send("studio","verify",{id:paid.id})));
  assert.ok(!("error" in await f.send("studio","record",{id:paid.id})));
  const recorded=structuredClone(f.b().orders[0]);
  await f.send("customer","offer");
  assert.notEqual(f.b().version,before.version);
  assert.deepEqual(f.b().history?.[0].orders[0],recorded);
});
test("[#443 RD-05] D-17 T-20 fixture archives cannot consume Studio restart slots or copy reset maps",async()=>{
  const f=fixture(),orders=[];
  for(let i=0;i<7;i++){
    const p=await f.paid("buyer-"+i,"2025550100");orders.push(p);
    await f.send("customer","reset",{},"buyer-"+i);
    f.advance(3*day);
  }
  assert.equal(f.b().history?.length,6);
  const last=structuredClone(f.b());
  assert.ok(!("error" in await f.send("studio","restart")));
  assert.equal(f.b().quantity,0);assert.equal(f.b().history?.length,7);
  assert.deepEqual(f.b().history?.flatMap(r=>r.orders),orders);
  assert.ok(f.b().history?.every(r=>r.rehearsalReset===undefined));
  assert.notEqual(f.b().version,last.version);
  const stopped=structuredClone(f.b());delete stopped.rehearsalReset;
  await f.send("customer","offer");assert.deepEqual(f.b(),stopped);
});
test("[#443 RD-05] D-17 T-20 reset capacity follows retained eligible receipts, not lifetime buyer count",async()=>{
  const now=1800000000000,prepared=fixture(),p=await prepared.paid("new-buyer");
  const batch=structuredClone(prepared.b());
  const resets:Record<string,string>={};
  // Old used passes are still independently viewable; their newest reset
  // markers remain necessary even though their pickup window has ended.
  batch.history=Array.from({length:7},(_,r)=>({...initial(),version:"fixture-"+r,quantity:25,opened:now-3*day,pickupUntil:now-2*day,
    orders:Array.from({length:r===6?10:25},(_,n)=>{const index=r*25+n,id="old-"+index,buyer="previous-"+index;resets[buyer]=id;
      return {id,buyer,phone:"+12025550100",units:1,expires:now-3*day,paid:now-3*day,used:now-3*day+1,code:index.toString(16).padStart(12,"0")};})}));
  resets["obsolete"]="no-longer-present";batch.rehearsalReset=resets;
  const f=fixture(batch),original=structuredClone(batch.history);
  const result=await f.send("customer","reset",{},"new-buyer");
  assert.ok(!("error" in result));assert.equal(f.b().rehearsalReset?.["new-buyer"],p.id);
  assert.equal(Object.keys(f.b().rehearsalReset??{}).length,161);
  assert.deepEqual(f.b().history,original);assert.deepEqual(f.b().orders,[p]);
  assert.ok("previousPasses" in result&&result.previousPasses?.some(x=>x.code===p.code));
});
test("[#443 RD-05] D-17 T-20 reset fails specifically and preserves the paid pass if the storage budget is exhausted",async()=>{
  const prepared=fixture(),p=await prepared.paid();const batch=structuredClone(prepared.b());
  batch.history=[{...initial(),version:"historic",audit:[{at:prepared.now(),role:"studio",action:"x".repeat(800001),version:"historic",quantity:0}]}];
  const f=fixture(batch);
  assert.deepEqual(await f.send("customer","reset"),{error:"fixture-reset-storage"});
  assert.deepEqual(f.b().orders,[p]);assert.deepEqual(f.b(),batch);
  const offer=await f.send("customer","offer");assert.ok("renewalBlocked" in offer&&offer.renewalBlocked==="storage");
});

test("[#443 RD-05] D-17 T-20 expired replacement hold cannot revive a reset pass",async()=>{
  const f=fixture(),p=await f.paid();
  await f.send("customer","reset");
  await f.send("customer","hold",{units:1,phone:"2025550101"});
  const offer=await f.send("customer","offer");assert.ok("own" in offer&&offer.own);
  f.advance(300001);
  const after=await f.send("customer","offer");
  assert.ok("receipt" in after&&after.receipt===null);
  assert.ok("previousPasses" in after&&after.previousPasses?.some(x=>x.code===p.code));
  assert.deepEqual(f.b().orders,[p]);
});
