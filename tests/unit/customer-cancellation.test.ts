import test from "node:test";
import assert from "node:assert/strict";
import {initial,run,type Actor,type Batch,type Order,type Store} from "../../lib/pilot/run";
import {quote,type Tax} from "../../lib/money/calculator";
import {pickupCodeFor} from "../../lib/pilot/pickup-code";
const now=1800000000000,cutoff=now+60000,version="test:1",buyer="synthetic-owner";
const actor:Actor={role:"customer",buyer,studioRun:true,rehearsal:true};
function fixture(mode:Tax["mode"]="added",change:Partial<Order>={},extra:Partial<Batch>={}){
  const order:Order={id:"synthetic-order-00000001",buyer,phone:"+12145550102",units:2,expires:now+300000,paid:now-1000,code:"SYNTHETIC",pickupCode:pickupCodeFor(246,true),...change};
  const batch:Batch={...initial(),version,quantity:2,opened:now-3600000,pickupSlot:{start:cutoff+3600000,end:cutoff+7200000},
    leadMinutes:60,practice:{price:9900,tax:{rate:825,mode},limit:2,name:"Synthetic offer",seller:"Test",address:"Test",
      unit:"pack",plural:"packs",feeds:4,contents:"Test",contains:[],poster:"",video:""},orders:[order],...extra};
  let state={batch,revision:0};
  const store:Store={async load(){return structuredClone(state);},async save(next,revision){
    if(revision!==state.revision)return false;
    state=structuredClone({batch:next,revision:revision+1});return true;
  }};
  const cancel=(at=now,a:Actor=actor,id=order.id,v=version)=>run(store,a,{action:"customer-cancel",id,version:v},()=>at);
  return {store,cancel,state:()=>state.batch,revision:()=>state.revision,order};
}
test("[#518 RD-01] [#518 RD-02] C-21 C-22 C-23 C-29 X-8 T-27 T-31 T-33 full original cents, tax, ownership, and one release",async()=>{
  for(const mode of ["added","included"] as const){
    const f=fixture(mode);
    const expected=quote(9900,2,{rate:825,mode});
    const first=await f.cancel();
    assert.deepEqual(first,{customerCancellation:{reference:"00000001",at:now,total:expected.total,tax:expected.tax}});
    const copy=f.state().orders[0];
    assert.equal(copy.refund,now);
    assert.deepEqual(copy.customerRefund,{at:now,total:expected.total,tax:expected.tax});
    assert.equal(copy.paid,f.order.paid);
    assert.equal(copy.code,f.order.code);
    const again=await f.cancel(cutoff+1);
    assert.deepEqual(again,first);
    assert.equal(f.revision(),1);
    assert.equal(f.state().audit.filter(a=>a.action==="customer-cancel").length,1);
    const offer=await run(f.store,actor,{action:"offer"},()=>now);
    assert.ok("free" in offer&&offer.free===2);
    const check=await run(f.store,{role:"restaurant",buyer:"",studioRun:true,rehearsal:true},{action:"check",method:"code",code:f.order.pickupCode,simulatePickup:true},()=>now);
    assert.deepEqual(check,{error:"refunded"});
  }
});
test("[#518 RD-01] C-22 C-29 T-27 T-31 T-33 strict cutoff, used/no-show, wrong browser, provider and wrong revision",async()=>{
  const cases=[
    {f:fixture(),at:cutoff,actor,id:undefined,v:undefined},
    {f:fixture(),at:cutoff+1,actor,id:undefined,v:undefined},
    {f:fixture(),at:cutoff+7200001,actor,id:undefined,v:undefined},
    {f:fixture("added",{used:now-50}),at:now,actor,id:undefined,v:undefined},
    {f:fixture("added",{stripe:{}}),at:now,actor,id:undefined,v:undefined},
    {f:fixture("added",{}, {mode:"test"}),at:now,actor,id:undefined,v:undefined},
    {f:fixture(),at:now,actor:{...actor,buyer:"other"},id:undefined,v:undefined},
    {f:fixture(),at:now,actor:{...actor,rehearsal:false},id:undefined,v:undefined},
    {f:fixture(),at:now,actor:{...actor,stripe:true},id:undefined,v:undefined},
    {f:fixture(),at:now,actor,id:"other",v:undefined},
    {f:fixture(),at:now,actor,id:undefined,v:"old:1"},
    {f:fixture("added",{}, {practice:undefined}),at:now,actor,id:undefined,v:undefined}
  ];
  for(const c of cases){
    assert.ok("error" in await c.f.cancel(c.at,c.actor,c.id,c.v));
    assert.equal(c.f.revision(),0);
    assert.equal(c.f.state().orders[0].refund,undefined);
  }
  assert.ok("customerCancellation" in await fixture().cancel(cutoff-1));
});
test("[#518 RD-01] C-29 T-31 T-33 concurrent handover and cancellation mutate only once",async()=>{
  const f=fixture();
  const staff:Actor={role:"restaurant",buyer:"",studioRun:true,rehearsal:true,handover:true};
  const rows=await Promise.all([f.cancel(),run(f.store,staff,{action:"redeem",id:f.order.id,method:"code",simulatePickup:true},()=>now)]);
  assert.equal(rows.filter(result=>!("error" in result)).length,1);
  assert.equal(f.revision(),1);
  assert.notEqual(!!f.state().orders[0].refund,!!f.state().orders[0].used);
});

test("[#525 RD-02] [#518 RD-01] [#518 RD-02] C-21 T-27 T-31 repeated pre-cutoff cancellation restores actual claimability without code reuse",async()=>{
  const f=fixture();
  assert.ok("customerCancellation" in await f.cancel());
  const codes=new Set([f.order.pickupCode]);
  // More than ceil(2*1.2) historical codes, but only one live allocation.
  for(let i=0;i<6;i++){
    const held=await run(f.store,actor,{action:"hold",version,units:1,phone:"21455501"+String(i+10)},()=>now);
    assert.ok("own" in held&&held.own,"restored inventory must actually accept holds");
    const id=held.own.id;
    const paid=await run(f.store,actor,{action:"complete",version,id},()=>now);
    assert.ok("receipt" in paid&&paid.receipt);
    const code=f.state().orders.find(o=>o.id===id)?.pickupCode;
    assert.ok(code&&!codes.has(code),"never reissue an old pickup code");
    codes.add(code);
    assert.ok("customerCancellation" in await f.cancel(now,actor,id));
    const offer=await run(f.store,actor,{action:"offer"},()=>now);
    assert.ok("free" in offer&&offer.free===2);
  }
  assert.equal(f.state().orders.filter(o=>o.customerRefund).length,7);
});
test("[#525 RD-01] [#525 RD-03] C-21 C-22 C-29 X-8 T-27 T-31 T-33 second refund wins once across devices and stale passes",async()=>{
  const f=fixture();
  const second={...actor,buyer:"other-device",customerCancellation:true};
  const first=await f.cancel();
  assert.ok("customerCancellation" in first);
  const hold=(a:Actor,phone:string)=>run(f.store,a,{action:"hold",version,units:1,phone},()=>now);
  async function buy(a:Actor){
    const held=await hold(a,"(214) 555-0102");
    assert.ok("own" in held&&held.own);
    const id=held.own.id;
    const paid=await run(f.store,a,{action:"complete",version,id},()=>now);
    assert.ok("receipt" in paid&&paid.receipt);
    return id;
  }
  const left=await buy(actor),right=await buy(second);
  const results=await Promise.all([f.cancel(now,actor,left),f.cancel(now,second,right)]);
  assert.equal(results.filter(x=>"customerCancellation" in x).length,1);
  assert.equal(results.filter(x=>"error" in x&&x.error==="cancellation-limit").length,1);
  const winner="customerCancellation" in results[0]?0:1;
  assert.deepEqual(await f.cancel(now,[actor,second][winner],[left,right][winner]),results[winner]);
  assert.deepEqual(await f.cancel(),first);
  const loser=await run(f.store,{...[actor,second][1-winner],customerCancellation:true},{action:"offer"},()=>now);
  assert.ok("receipt" in loser&&loser.receipt&&"customerCancellationLimited" in loser.receipt&&loser.receipt.customerCancellationLimited);
  assert.ok(!("customerCancel" in loser.receipt));
  assert.equal(f.state().audit.filter(e=>e.action==="customer-cancel").length,2);
  const fresh={...actor,buyer:"fresh-browser"};
  assert.deepEqual(await hold(fresh,"+12145550102"),{error:"cancellation-limit"});
  assert.ok("own" in await hold(fresh,"2145550103"));
});

test("[#525 RD-02] C-24 R-14 T-27 T-31 [#530 RD-02] 300 refunded orders retain history without using active stock or leaking between Drops",async()=>{
  const {order}=fixture();
  const cancelled=Array.from({length:300},(_,i)=>({...order,id:"old-"+i,phone:"+1"+["202","214","972"][Math.floor(i/100)]+"55501"+String(i%100).padStart(2,"0"),
    buyer:"previous-"+i,code:"OLD"+i,pickupCode:undefined,refund:now,customerRefund:{at:now,total:21434,tax:1634}}));
  const f=fixture("added",{}, {orders:cancelled});
  const offer=await run(f.store,actor,{action:"offer"},()=>now);
  assert.ok("free" in offer&&offer.free===2);
  const hold={action:"hold",phone:"2025550102",version,units:1};
  assert.ok("own" in await run(f.store,actor,hold,()=>now));
  assert.equal(f.state().orders.filter(o=>o.customerRefund).length,300);
  const next=fixture("added",{}, {orders:[],history:[{...f.state(),orders:cancelled,version:"previous:1"}]});
  assert.ok("own" in await run(next.store,actor,{...hold,phone:"2145550102"},()=>now));
  const admin=fixture("added",{}, {orders:[{...order,refund:now},{...order,id:"admin",refund:now}]});
  assert.ok("own" in await run(admin.store,actor,{...hold,phone:"2145550102"},()=>now));
});
