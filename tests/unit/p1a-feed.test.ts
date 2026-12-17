import test from "node:test";
import assert from "node:assert/strict";
import { fixtureTables,fixtureView,scenario,FIXTURE_NOW } from "../../lib/feed/fixtures";
import { anonymous,countdown,presentFace,quietWhen,refreshDelay,wholeDollars, type FaceSettings } from "../../lib/feed/face";
import { currentRun,runState,readFeed } from "../../lib/feed/model";
import { previewSettings,stagingPreviewAllowed } from "../../lib/feed/preview";

const on:FaceSettings={livePayments:"on",claimsPaused:false,dropListEnabled:true};
function get(key:Parameters<typeof fixtureView>[0]){
  const v=fixtureView(key), s=v.snapshot.slides[v.index], r=s.drops.find(d=>d.drop.id===v.selectedDrop)!.run;
  return {r,z:s.area.time_zone,now:v.snapshot.now};
}
test("[#302 RD-03] D-17 D-18 D-43 D-44 exact state table rows 1–12 from fixtures",()=>{
  const want=[
    [1,"18 left","Back soon"],[2,"18 left","Claim for $25"],[3,"18 left","Show my pass"],
    [4,"All being claimed","Show my pass"],[5,"All being claimed","Check again"],
    [6,"Opens Fri 10 AM","You're on the list"],[7,"Opens Fri 10 AM","Check your texts to confirm"],[8,"Opens Fri 10 AM","Remind me"],
    [9,"Sold out in 3 hours","Show my pass"],[10,"Sold out in 3 hours","You're on the list"],[11,"Sold out in 3 hours","Check your texts to confirm"],[12,"Sold out in 3 hours","Tell me next time"]
  ];
  for(const [row,fact,action] of want){
    const {key,customer}=scenario(Number(row));const {r,z,now}=get(key);
    const state=presentFace(r,now,z,row===1?{...on,livePayments:"off"}:on,customer);
    assert.deepEqual([state.row,state.fact,state.action],[row,fact,action]);
  }
  const {r,z,now}=get("taco");
  assert.equal(presentFace(r,now,z,on,{...anonymous,follow:"confirmed",hasUnusedPass:true}).action,"Claim for $25");
  assert.equal(presentFace(r,now,z,{...on,claimsPaused:true}).action,"Back soon");
  assert.equal(presentFace(r,now,z,{...on,livePayments:"owner_only"}).action,"Back soon");
  assert.equal(presentFace(r,now,z,{...on,livePayments:"owner_only"},{...anonymous,ownerAllowed:true}).action,"Claim for $25");
  const closed=get("closed");
  assert.deepEqual([presentFace(closed.r,closed.now,closed.z,on).fact,presentFace(closed.r,closed.now,closed.z,on).action],["Closed","Tell me next time"]);
  for(const key of ["scheduled","sold-out","closed"] as const){
    const x=get(key);const face=presentFace(x.r,x.now,x.z,{...on,dropListEnabled:false});
    assert.equal(face.plainStatus,true);assert.equal(face.action,key==="scheduled"?"Opens Fri 10 AM":key==="sold-out"?"Sold out":"Closed");
    assert.equal(presentFace(x.r,x.now,x.z,{...on,livePayments:"off",dropListEnabled:false}).action,"Back soon");
  }
});
test("[#302 RD-03] P1a cannot expose real commerce or be enabled outside staging",()=>{
  for(const mode of [undefined,"off","owner_only","on","invalid"])assert.deepEqual(previewSettings({LIVE_PAYMENTS:mode,DROPLIST_ENABLED:"on"}),{livePayments:"off",claimsPaused:false,dropListEnabled:false});
  assert.deepEqual(previewSettings({LIVE_PAYMENTS:"on",CLAIMS_PAUSED:"on"}),{livePayments:"off",claimsPaused:true,dropListEnabled:false});
  assert.equal(stagingPreviewAllowed({HELLODROP_ENV:"staging"}),true);
  assert.equal(stagingPreviewAllowed({DEALSPRO_ENV:"staging"}),true);
  for(const env of [{},{HELLODROP_ENV:"production"},{DEALSPRO_ENV:"production"},{HELLODROP_ENV:"staging",DEALSPRO_ENV:"production"}])assert.equal(stagingPreviewAllowed(env),false);
});
test("[#302 RD-03] D-19 D-20 D-21 R-7/R-20 refresh/state/cancelled and unapproved runs",()=>{
  const {r,z,now}=get("taco");
  const held={...r,held_units:18};
  const sold={...r,paid_units:25,first_sold_out_at:new Date(now).toISOString()};
  assert.equal(refreshDelay(presentFace(r,now,z,on)),30000);
  assert.equal(refreshDelay(presentFace(held,now,z,on)),10000);
  assert.equal(runState(sold,now),"sold_out");
  assert.equal(presentFace(sold,now,z,on).fact,"Sold out in 4 hours");
  assert.equal(presentFace({...sold,first_sold_out_at:new Date(Date.parse(r.opens_at)+185*60000).toISOString()},now,z,on).fact,"Sold out in 3 hours");
  const cancelled={...r,run_number:2,cancelled_at:new Date(now).toISOString()};
  const unapproved={...r,run_number:3,approved_at:null};
  assert.equal(currentRun([r,cancelled,unapproved],now)?.id,r.id);
  assert.equal(readFeed({...fixtureTables,drop_runs:[cancelled,unapproved]},now).slides.length,0);
});
test("[#302 RD-04] whole dollars, remaining units and exact countdown D-13 D-17 D-45",()=>{
  assert.equal(wholeDollars(2400),"$24");
  for(const v of [2499,0,20100,Infinity])assert.throws(()=>wholeDollars(v));
  assert.equal(countdown((3*60+12)*60000),"closes in 3h 12m");
  assert.equal(countdown(42*60000),"closes in 42m");
  assert.equal(countdown(59999),"closes in under 1m");
  const {r,z,now}=get("taco");
  assert.equal(presentFace({...r,held_units:3},now,z,on).fact,"15 left");
  assert.equal(presentFace({...r,held_units:12,closes_at:new Date(now+30*3600000).toISOString()},now,z,on).fact,"6 left");
  assert.equal(presentFace({...r,held_units:12,closes_at:new Date(now+192*60000).toISOString()},now,z,on).fact,"6 left · closes in 3h 12m");
  assert.equal(presentFace({...r,closes_at:new Date(now+42*60000).toISOString()},now,z,on).fact,"18 left · closes in 42m");
  assert.equal(quietWhen(r,FIXTURE_NOW,z),"Thu, 5–8 PM");
  const thali=get("thali");assert.equal(quietWhen(thali.r,thali.now,thali.z),"Jan 4–14");
});
test("[#302 RD-05] dimming applies to sold out, closed and paused; payment-off alone is not paused",()=>{
  for(const key of ["sold-out","closed"] as const){const x=get(key);assert.equal(presentFace(x.r,x.now,x.z,on).dimmed,true);}
  const x=get("taco");assert.equal(presentFace(x.r,x.now,x.z,{...on,claimsPaused:true}).dimmed,true);assert.equal(presentFace(x.r,x.now,x.z,{...on,livePayments:"off"}).dimmed,false);
});
test("[#302 RD-04] §4 fixture fields and §12 template limits, all seeded posters present",()=>{
  for(const r of fixtureTables.drop_runs){
    assert.equal(r.price_cents%100,0);assert.ok(r.price_cents>=500&&r.price_cents<=20000);
    assert.ok(r.quantity>=5&&r.quantity<=500);assert.ok(r.paid_units+r.held_units<=r.quantity);
    assert.ok(r.name.split(/\s+/).length<=4&&r.name.length<=28);
    assert.ok(!r.short_name||r.short_name.length<=10);assert.ok(r.description.length<=120);
    assert.ok(r.includes.length&&r.allergens.length);assert.ok(r.approved_at&&r.approved_by);
    assert.match(r.poster_url,/^\/p1a-fixtures\/[a-z-]+\.webp$/);assert.equal(r.video_url,null);
  }
});
