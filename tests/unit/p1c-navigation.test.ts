import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {fixtureTables,fixtureView,FIXTURE_NOW,readPreview} from "../../lib/feed/fixtures";
import {bestDrop,keepVisitOrder,readFeed,MAX_RESTAURANTS_PER_AREA} from "../../lib/feed/model";
import {dropPath,selectedEntry,slideDelta,snapIndex,swipeAxis,previewRoute} from "../../lib/feed/navigation";

test("[#306 RD-01] one slide and bounded drag navigation",()=>{
  assert.deepEqual([-400,-51,-49,49,51,400].map(x=>slideDelta(x,0)),[1,1,0,0,-1,-1]);
  assert.equal(snapIndex(0,-1,4),0);assert.equal(snapIndex(3,1,4),3);
  assert.equal(snapIndex(1,1,4),2);
});
test("[#306 RD-02] named drop selection retained by restaurant, share path and best default",()=>{
  const v=fixtureView("thali"),s=v.snapshot.slides[v.index];
  assert.equal(s.restaurant.id,"saffron-table");assert.equal(bestDrop(s,FIXTURE_NOW).drop.id,"biryani");
  assert.equal(selectedEntry(s,{"saffron-table":"thali"},FIXTURE_NOW).drop.id,"thali");
  assert.equal(dropPath(s,selectedEntry(s,{"saffron-table":"biryani"},FIXTURE_NOW)),"/prosper/saffron-table/biryani");
});
test("[#306 RD-03] gesture axes and vertical discrimination",()=>{
  assert.equal(swipeAxis(5,4),null);assert.equal(swipeAxis(60,-32),"horizontal");assert.equal(swipeAxis(12,-60),"vertical");assert.equal(slideDelta(50,-75),0);
});
test("[#306 RD-05] state/time rank, deterministic ties, per area cap and direct extra",()=>{
  const now=FIXTURE_NOW;
  assert.deepEqual(readFeed(fixtureTables,now).slides.map(s=>s.restaurant.id),["casa-lumbre","saffron-table","brick-ember","jade-lantern"]);
  const base=fixtureTables.restaurants[0],drop=fixtureTables.drops[0],run=fixtureTables.drop_runs[0];
  const more=Array.from({length:10},(_,i)=>({restaurant:{...base,id:"r"+i,slug:"r"+i},drop:{...drop,id:"d"+i,slug:"d"+i,restaurant_id:"r"+i},run:{...run,id:"u"+i,drop_id:"d"+i}}));
  const tables={...fixtureTables,restaurants:[base,...more.map(x=>x.restaurant)],drops:[drop,...more.map(x=>x.drop)],drop_runs:[run,...more.map(x=>x.run)]};
  const first=readFeed(tables,now);
  assert.equal(first.slides.length,MAX_RESTAURANTS_PER_AREA);
  assert.deepEqual(first.slides.map(s=>s.restaurant.id),readFeed({...tables,restaurants:[...tables.restaurants].reverse()},now).slides.map(s=>s.restaurant.id));
  const outside=more.find(x=>!first.slides.some(s=>s.restaurant.id===x.restaurant.id))!;
  const linked=readFeed(tables,now,{targetDropId:outside.drop.id});
  assert.equal(linked.slides.length,MAX_RESTAURANTS_PER_AREA+1);
  assert.equal(linked.slides[0].restaurant.id,outside.restaurant.id);
  const updated={...tables,drop_runs:tables.drop_runs.map(r=>r.id===first.slides[0].drops[0].run.id?{...r,closes_at:"2026-12-18T23:00:00Z",paid_units:9}:r)};
  const refreshed=readFeed(updated,now,{visitIds:first.slides.map(s=>s.restaurant.id)});
  const stable=keepVisitOrder(first,refreshed);
  assert.deepEqual(stable.slides.map(s=>s.restaurant.id),first.slides.map(s=>s.restaurant.id));
  assert.equal(stable.slides[0].drops[0].run.paid_units,9);
  const old={...run,closes_at:new Date(now-15*86400000).toISOString(),opens_at:new Date(now-16*86400000).toISOString()};
  const oldTables={...fixtureTables,drop_runs:[old]};
  assert.equal(readFeed(oldTables,now).slides.length,0);
  assert.equal(readFeed(oldTables,now,{targetDropId:"taco"}).slides.length,1);
});
test("[#306 RD-05] canonical linked drop, retired replacement, unknown/cancelled fallback, empty",()=>{
  const named=readPreview({kind:"route",area:"prosper",restaurant:"saffron-table",drop:"thali"});
  assert.equal(named.kind,"view");if(named.kind==="view"){assert.equal(named.view.selectedDrop,"thali");assert.equal(named.view.index,0);}
  const area=readPreview({kind:"route",area:"prosper"});assert.equal(area.kind,"view");if(area.kind==="view")assert.equal(area.view.selectedDrop,"biryani");
  for(const [drop,path] of [["retired-taco","/frisco/casa-lumbre/taco"],["cancelled-taco","/frisco"],["no-run-taco","/frisco"],["unknown","/frisco"]]){
    assert.deepEqual(readPreview({kind:"route",area:"frisco",restaurant:"casa-lumbre",drop}),{kind:"redirect",path});
  }
  assert.deepEqual(previewRoute(fixtureTables,FIXTURE_NOW,"unknown"),{kind:"redirect",path:"/?p1a=area-last"});
  assert.equal(fixtureView("empty").snapshot.slides.length,0);
});
test("[#306 RD-06] reviewed art-only poster and social preview asset bytes (#304 repair)",()=>{
  const files={
    "thali.webp":"77d8b2d0b062ab714a6122b33166a52f009b7ed194f378abb949927cb7780732",
    "thali-og.jpg":"b8bd4fdf8ecacdd98f2f1ec1aff514f701c60a7cfc401e1415333c8728e84b58",
    "biryani.webp":"5afb91218af13aee60cba1b1e8b16c91850b4e9eab701e092817463574cb8b13",
    "biryani-og.jpg":"e4c74eb92544a7c40d157876d20db51143a1b4ef7ac950e4b7c54945b4f7af5c"
  };
  for(const [file,hash] of Object.entries(files))assert.equal(createHash("sha256").update(readFileSync("public/p1a-fixtures/"+file)).digest("hex"),hash);
});
