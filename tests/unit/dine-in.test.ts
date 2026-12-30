import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {empty,isDraft,issues,readyOffer,type Draft} from "../../lib/drops/setup";
import {openStudio} from "../../lib/drops/studio-db";
import {previewSlide} from "../../lib/drops/preview-slide";
import {guests,seatingLine,serving} from "../../lib/drops/dine-in";
import {openPass,passToken} from "../../lib/pilot/saved-pass";
import {buyerPreview,kitchenPreview} from "../../lib/pilot/message-preview";
import {initial,type Batch,type Order} from "../../lib/pilot/run";

const id=randomUUID();
const draft:Draft={...empty,format:"dine_in",poster:id,restaurant:"Test Kitchen",name:"Thali for Two",feeds:"2",unit:"thali",plural:"thalis",
  contents:"Two thalis",contains:["Milk"],stock:"25",price:"30",tax:"8.25",mode:"added",limit:"2",date:"2099-01-16",start:"18:00",end:"20:00",
  prep:"60",phone:"2145550100",city:"Prosper",address:"123 Sample Way",opens:"2020-01-01T09:00",cutoff:"2099-01-16T12:45"};

test("[#515 RD-01] F-11 DI-1 A Drop records pickup or dine in, and old Drops without a choice stay pickup",()=>{
  assert.ok(readyOffer(draft));
  assert.equal(previewSlide({id,revision:1,draft} as Parameters<typeof previewSlide>[0]).drops[0].run.format,"dine_in");
  const {format:_,...old}=draft;
  assert.ok(isDraft(old));
  assert.ok(!Object.hasOwn(old,"format"));
  assert.equal(previewSlide({id,revision:1,draft:old} as Parameters<typeof previewSlide>[0]).drops[0].run.format,"pickup");
  for(const format of ["","delivery","both",null,1,undefined])assert.equal(isDraft({...draft,format}),false);
  assert.match(issues({...draft,date:""},0)[2]!,/dine-in date/);
  assert.match(issues({...draft,address:""},0)[2]!,/restaurant address/);
  assert.match(issues({...old,date:""},0)[2]!,/pickup date/);
});

test("[#515 RD-02] F-11 DI-3 DI-4 C-2 X-1 X-8 T-33 A paid dine-in order carries seating words, works once and is refused outside its hours",async()=>{
  const db=await openStudio();
  try{
    const poster=await db.upload("image/png",new Uint8Array([1])),drop=randomUUID();
    await db.save({id:drop,revision:0,draft:{...draft,poster}});
    for(const step of ["submit","confirm","publish"] as const)await db.decide(draft.restaurant,drop,1,step);
    const shop=db.practice(drop,1),version=drop+":1";
    const offer=await shop.buyer("a",{action:"offer"});
    assert.ok("dineIn" in offer&&offer.dineIn===true&&offer.feeds===2);
    const held=await shop.buyer("a",{action:"hold",phone:"202-555-0100",units:2,version});
    assert.ok("own" in held&&held.own);
    const paid=await shop.buyer("a",{action:"complete",id:held.own.id,version});
    assert.ok("receipt" in paid&&paid.receipt&&"dineIn" in paid.receipt&&"pickupCode" in paid.receipt);
    assert.equal(paid.receipt.dineIn,true);
    assert.equal(paid.receipt.feeds,4);
    assert.equal(paid.receipt.total,6495);
    const end=Date.parse("2099-01-17T02:00:00Z");
    const late=await shop.lookup(paid.receipt.pickupCode!,()=>end);
    assert.ok("error" in late&&late.error==="window");
    const found=await shop.lookup(paid.receipt.pickupCode!);
    assert.ok("selection" in found&&"dineIn" in found&&found.dineIn===true);
    const done=await shop.handOver(found.selection);
    assert.ok("used" in done&&done.used);
    const again=await shop.lookup(paid.receipt.pickupCode!);
    assert.ok("error" in again&&again.error==="used");
  }finally{await db.close();}
});

test("[#515 RD-03] DI-3 DI-4 M-19 PX-1 Saved pass and order texts say dine in, and pickup words never change",()=>{
  const start=Date.parse("2027-01-17T00:00Z"),key="k".repeat(64),host="staging-site.hellodrop.ai";
  const make=(dineIn?:true)=>{
    const o:Order={id:"abcdef123456",buyer:"b",units:2,phone:"+12025550100",expires:20,paid:10,code:"ABCDEF123456",pickupCode:"1209"};
    const b:Batch={...initial(),version:id+":1",quantity:25,opened:1,pickupSlot:{start,end:start+7200000},orders:[o],
      messageTerms:{name:"Thali",restaurant:"Test",dineIn},
      practice:{name:"Thali",seller:"Test",address:"Here",contents:"Food",contains:[],price:3000,unit:"thali",plural:"thalis",limit:2,feeds:2,
        tax:{rate:0,mode:"included"},video:"",poster:"",dineIn}};
    return {o,b,pass:(now:number)=>openPass(b,passToken(key,host,b.version,o),key,host,now)};
  };
  const eat=make(true),carry=make();
  const shown=eat.pass(start);
  assert.ok(shown&&"seating" in shown);
  assert.equal(shown.window,"Dine in");
  assert.equal(shown.instructions,"Show this code when you arrive");
  assert.equal(shown.seating,"Covers 4 people. "+seatingLine);
  assert.deepEqual(eat.pass(start+7200000),{status:"Dine-in ended"});
  assert.match(buyerPreview(eat.b,eat.o,"b",start)!,/Dine in Sat, Jan 16.*Show your pass when you arrive\.$/);
  assert.match(buyerPreview(carry.b,carry.o,"b",start)!,/Pickup Sat, Jan 16.*Show your pass at pickup\.$/);
  assert.match(kitchenPreview(eat.b,start,start)!,/Final count: 2 x Thali at Test\. Dine in Sat/);
  for(const preview of [buyerPreview(eat.b,eat.o,"b",start),kitchenPreview(eat.b,start,start)]){
    assert.ok(preview?.includes("Covers 4 people. "+seatingLine));
  }
  assert.ok(!buyerPreview(carry.b,carry.o,"b",start)?.includes(seatingLine));
  assert.ok(!kitchenPreview(carry.b,start,start)?.includes(seatingLine));
  eat.o.used=start;assert.deepEqual(eat.pass(start+1),{status:"Dined in"});
  assert.equal(guests(1),"Covers 1 person");
  assert.equal(serving(undefined).action,"Hand over");
  assert.equal(serving(true).action,"Seat guests");
});
