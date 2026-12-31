import {test} from "node:test";
import assert from "node:assert/strict";
import {initial,run,type Batch,type Actor,type Store} from "../../lib/pilot/run";
import {openingPollDelay,openingRemaining} from "../../lib/feed/window";

const opens=Date.parse("2027-01-08T00:00:00Z"),version="sample:1";
function fixture(card=false,patch:Partial<Batch>={}){
  let state:Batch={...initial(),version,quantity:20,confirmed:opens-86400000,opened:opens,
    pickupSlot:{start:opens+8*3600000,end:opens+10*3600000},leadMinutes:240,
    practice:{price:3200,tax:{rate:825,mode:"included"},limit:2,name:"Tray",seller:"Test Kitchen",
      address:"1 Test",unit:"tray",plural:"trays",feeds:4,contents:"Rice",contains:[],poster:"",video:""},
    ...(card?{mode:"test" as const}:{}),...patch};
  let writes=0;
  const store:Store={load:async()=>({batch:structuredClone(state),revision:writes}),
    save:async(next,rev)=>{assert.equal(rev,writes);state=structuredClone(next);writes++;return true;}};
  const actor:Actor={role:"customer",buyer:"synthetic",studioRun:true,rehearsal:true,stripe:card};
  const send=(action:string,now:number,extra:Partial<Actor>={})=>run(store,{...actor,...extra},
    {action,version,phone:"2025550100",units:1},()=>now);
  return {send,writes:()=>writes};
}
test("[#549 RD-02] Server opening evidence and exact early hold/complete refusal",async()=>{
  for(const card of [false,true]){
    const f=fixture(card);
    const before=await f.send("offer",opens-60000);
    assert.ok("openingWindow" in before&&"closed" in before&&before.closed);
    assert.deepEqual(before.openingWindow,{asOf:opens-60000,opensAt:opens});
    assert.equal("claimWindow" in before&&before.claimWindow,undefined);
    assert.deepEqual(await f.send("hold",opens-60000),{error:"paused"});
    if(!card)assert.deepEqual(await f.send("complete",opens-1),{error:"paused"});
    assert.equal(f.writes(),0);
    for(const now of [opens,opens+60000]){
      const offer=await f.send("offer",now);
      assert.ok("closed" in offer&&!offer.closed&&offer.claimWindow);
      assert.equal("openingWindow" in offer,false);
      assert.equal(offer.claimWindow.asOf,now);
    }
    const held=await f.send("hold",opens+60000);
    assert.ok("own" in held&&held.own);
    assert.equal(f.writes(),1);
  }
});
test("[#549 RD-02] Suppress future opening evidence for stopped or cancelled snapshots",async()=>{
  for(const patch of [{paused:true},{cancelled:opens-1},{confirmed:undefined},{quantity:0}]){
    const f=fixture(false,patch);
    const offer=await f.send("offer",opens-60000);
    assert.equal("openingWindow" in offer,false);
    assert.equal(f.writes(),0);
  }
  const f=fixture();
  assert.equal("openingWindow" in await f.send("offer",opens-60000,{paused:true}),false);
});
test("[#549 RD-02] Monotonic elapsed time only drives the display; zero does not grant checkout",()=>{
  const window={asOf:opens-60000,opensAt:opens};
  assert.equal(openingRemaining(window,0),60000);
  assert.equal(openingRemaining(window,59999),1);
  assert.equal(openingRemaining(window,60000),0);
  assert.equal(openingRemaining(window,120000),0);
  assert.equal(openingRemaining(window,-1),null);
  assert.equal(openingRemaining(window,NaN),null);
  assert.equal(openingRemaining({asOf:opens,opensAt:opens},0),null);
});


test("[#549 RD-02] Scheduled refresh wakes at the server boundary without changing availability",()=>{
  const window={asOf:opens-60000,opensAt:opens};
  assert.equal(openingPollDelay(window,0,15000),15000);
  assert.equal(openingPollDelay(window,59000,15000),1000);
  assert.equal(openingPollDelay(window,59999,15000),250);
  assert.equal(openingPollDelay(window,60000,15000),250);
  assert.equal(openingPollDelay(window,120000,15000),250);
  assert.equal(openingPollDelay(window,NaN,15000),15000);
  assert.equal(openingPollDelay(undefined,0,15000),15000);
  assert.equal(openingPollDelay({asOf:opens,opensAt:opens},0,15000),15000);
});
