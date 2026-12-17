import test from "node:test";
import assert from "node:assert/strict";
import {fixtureTables,fixtureView} from "../../lib/feed/fixtures";
import {areaKey,HOW_DROPS_WORK,shareCurrent,sheetFacts,sheetSwipe} from "../../lib/feed/sheets";

test("[#305 RD-01] exact taco and thali detail facts from fixture run",()=>{
  for(const [key,where,when,price] of [["taco","Casa Lumbre · Frisco","Thu, 5–8 PM","$25 total. No fees."],["thali","Saffron Table · Prosper","Jan 4–14","$24 total. No fees."]] as const){
    const view=fixtureView(key),s=view.snapshot.slides[view.index],d=s.drops.find(d=>d.drop.id===view.selectedDrop)!;
    assert.deepEqual(sheetFacts(s,d,view.snapshot.now),[{label:"Where",value:where},{label:"How",value:"Pickup"},{label:"When",value:when},{label:"Price",value:price}]);
  }
});
test("[#305 RD-02] exact three how-drops steps, no early-access promise",()=>{
  assert.deepEqual(HOW_DROPS_WORK,["Claim a drop before it runs out","Pay once. The price is the whole price","Show your pass at the restaurant"]);
});
test("[#305 RD-03] direction discrimination only vertical and at least 50px",()=>{
  assert.equal(sheetSwipe(10,-80,"up"),true);
  for(const [x,y] of [[80,-30],[10,-49],[50,-50],[0,80]])assert.equal(sheetSwipe(x,y,"up"),false);
  assert.equal(sheetSwipe(10,80,"down"),true);
  for(const [x,y] of [[80,30],[10,49],[50,50],[0,-80]])assert.equal(sheetSwipe(x,y,"down"),false);
});
test("[#305 RD-04] native share uses current URL; cancel does not copy; fallback copies only same URL",async()=>{
  const url="https://example.invalid/?p1a=taco",title="Taco Family Box",calls:unknown[]=[];
  const clipboard={writeText:async(text:string)=>{calls.push(text);}};
  assert.equal(await shareCurrent(url,title,{share:async data=>{calls.push(data);},clipboard}),"shared");
  assert.deepEqual(calls,[{title,url}]);
  assert.equal(await shareCurrent(url,title,{share:async()=>{throw new DOMException("Cancelled","AbortError");},clipboard}),"cancelled");
  assert.deepEqual(calls,[{title,url}]);
  assert.equal(await shareCurrent(url,title,{share:async()=>{throw Error("unavailable");},clipboard}),"copied");
  assert.deepEqual(calls,[{title,url},url]);
  assert.equal(await shareCurrent(url,title,{share:undefined,clipboard:{writeText:async()=>{throw Error("denied");}}}),"unavailable");
});
test("[#305 RD-05] area keys allow only real fixture areas, filtered snapshot contains only selected area",()=>{
  assert.deepEqual(fixtureTables.areas.map(a=>a.slug),["frisco","prosper"]);
  assert.equal(areaKey("frisco"),"area-frisco");assert.equal(areaKey("prosper"),"area-prosper");assert.equal(areaKey("https://x"),undefined);
  for(const [key,name,labels] of [["area-frisco","Frisco",["Tacos","Dim sum"]],["area-prosper","Prosper",["Indian","Pizza"]]] as const){
    const view=fixtureView(key);
    assert.deepEqual(view.snapshot.slides.map(s=>s.area.name),[name,name]);
    assert.deepEqual(view.snapshot.slides.map(s=>s.cuisine.label),labels);
    assert.equal(view.index,0);
  }
});
