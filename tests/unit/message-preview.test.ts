import {test} from "node:test";
import assert from "node:assert/strict";
import {initial,run,type Order,type Batch,type Store} from "../../lib/pilot/run";
import {buyerPreview,kitchenPreview} from "../../lib/pilot/message-preview";
const start=Date.parse("2027-01-17T00:00Z"),cutoff=start-6*3600000;
const sale:Order={buyer:"mine",id:"abcdef123456",paid:cutoff-18000,phone:"+12025550100",code:"private",pickupCode:"1234",units:2,expires:cutoff+9000};
function fixture():Batch{
  return {...initial(),version:"sample:1",quantity:25,opened:cutoff-80000,leadMinutes:360,
    pickupSlot:{start,end:start+7200000},orders:[{...sale}],messageTerms:{name:"Family Tray",restaurant:"Test Kitchen"}};
}
function store(b:Batch):Store{
  return {load:async()=>({batch:b,revision:0}),save:async()=>{throw Error("Unexpected write");}};
}
test("[#460 RD-01] M-19 M-22 X-2 T-24 paid buyer sees only their active test receipt and no private details",async()=>{
  const b=fixture();
  const expected="HelloDrop test. Paid for 2 x Family Tray at Test Kitchen. Pickup Sat, Jan 16, 6:00 PM - 8:00 PM CT. Show your pass at pickup.";
  const actor={role:"customer" as const,buyer:sale.buyer,rehearsal:true,studioRun:true,messagePreview:true};
  const read=async(who:typeof actor)=>run(store(b),who,{action:"offer"},()=>cutoff);
  const result=await read(actor);
  assert.ok("passSms" in result&&result.passSms===expected);
  assert.ok(!("kitchenSms" in result));
  for(const other of [{buyer:"not-mine"},{messagePreview:false},{rehearsal:false}])
    assert.ok(!("passSms" in await read({...actor,...other})));
  assert.equal(buyerPreview(b,{...sale},sale.buyer,cutoff),undefined);
  for(const change of [{used:cutoff},{refund:cutoff},{paid:undefined},{stripe:{}},{code:undefined}]){
    b.orders=[{...sale,...change}];
    assert.equal(buyerPreview(b,b.orders[0],sale.buyer,cutoff),undefined);
  }
});
test("[#460 RD-02] C-18 C-19 M-23 T-28 kitchen preview after cutoff counts units and waits for active holds",async()=>{
  const b=fixture(),o=b.orders[0];
  o.used=cutoff-1;
  b.history=[fixture()];
  b.orders.push({...sale,id:"refunded",refund:cutoff-1},{...sale,id:"hold",paid:undefined,expires:cutoff+1500});
  const actor={role:"restaurant" as const,buyer:"",studioRun:true,rehearsal:true,messagePreview:true};
  const read=async(now:number,enabled=true)=>{
    const result=await run(store(b),{...actor,messagePreview:enabled},{action:"staff"},()=>now);
    assert.ok("staff" in result&&!("passSms" in result));
    return result.kitchenSms;
  };
  assert.equal(await read(cutoff-1),undefined);
  assert.equal(await read(cutoff),undefined);
  assert.equal(await read(cutoff+1500,false),undefined);
  assert.equal(await read(cutoff+1500),"HelloDrop test. Final count: 2 x Family Tray at Test Kitchen. Pickup Sat, Jan 16, 6:00 PM - 8:00 PM CT.");
  b.orders[2].paid=cutoff+1000;
  assert.match((await read(cutoff+2000))!,/Final count: 4 x/);
  assert.equal(await read(start+7200000),undefined);
  b.cancelled=cutoff;
  assert.equal(kitchenPreview(b,start,cutoff),undefined);
});
