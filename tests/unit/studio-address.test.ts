import assert from "node:assert/strict";
import {test} from "node:test";
import {lookup,locateDraft} from "../../lib/drops/census";
import {empty,isDraft} from "../../lib/drops/setup";
import {previewSlide} from "../../lib/drops/preview-slide";

const draft={...empty,address:"10 Main St",city:"Frisco",phone:"2145550100",price:"32",tax:"0",date:"2030-02-02",start:"18:00",end:"19:00",prep:"30",opens:"2030-02-01T12:00"};
const match={matchedAddress:"10 MAIN ST, FRISCO, TX, 75034",coordinates:{x:-96.8,y:33.15},addressComponents:{state:"TX",city:"FRISCO"}};
const fake=(...addressMatches:unknown[]):typeof fetch=>async()=>Response.json({result:{addressMatches}});
test("[#517 RD-01] [#517 RD-02] D-38 D-41 S-3 T-104 only a verified restaurant pin reaches preview",async()=>{
  const saved=await locateDraft(draft,undefined,async(url,options)=>{
    const u=new URL(String(url));
    assert.equal(u.origin,"https://geocoding.geo.census.gov");
    assert.equal(u.searchParams.get("address"),"10 Main St, Frisco, TX");
    assert.equal(options?.redirect,"error");
    assert.ok(options?.signal);
    assert.ok(!u.href.includes(draft.phone));
    return fake(match)(url);
  });
  assert.ok(isDraft(saved));
  assert.equal(previewSlide({draft:saved,id:"test",revision:1}).restaurant.lat,33.15);
  assert.equal((await locateDraft({...saved,restaurantPin:null},saved,fake())).restaurantPin?.lng,-96.8);
  const old={...draft};
  const checked=await locateDraft(old,old,fake(match));
  assert.equal(checked.restaurantPin?.lat,33.15);
  assert.equal(Object.hasOwn(old,"restaurantPin"),false);
  assert.deepEqual(old,draft);
});
test("[#517 RD-02] D-41 S-3 T-104 no pin for ambiguous, invalid, oversized, timed out or non-Texas results",async()=>{
  const requests:typeof fetch[]=[fake(),fake(match,match),fake({...match,addressComponents:{state:"OK",city:"FRISCO"}}),
    fake({...match,coordinates:{x:0,y:0}}),fake({...match,coordinates:{x:"-96",y:33}}),
    async()=>new Response("x".repeat(33000)),async()=>{throw new DOMException("timeout","TimeoutError");}];
  for(const request of requests)assert.equal(await lookup(draft.address,draft.city,request),null);
});
test("[#517 RD-02] D-41 S-3 T-104 edits invalidate old pins, late results cannot mutate a newer address",async()=>{
  let reply!:(response:Response)=>void;
  const pending=locateDraft(draft,undefined,()=>new Promise<Response>(resolve=>{reply=resolve;}));
  const newer={...draft,city:"Prosper"};
  reply(await fake(match)("https://example.invalid"));
  const previous=await pending;
  assert.ok(previous.restaurantPin);
  const edited=await locateDraft({...newer,restaurantPin:previous.restaurantPin},previous,fake(match));
  assert.equal(edited.restaurantPin,null);
  assert.equal(previewSlide({id:"test",revision:2,draft:edited}).restaurant.lat,null);
});

test("[#517 RD-02] D-41 S-3 T-104 legacy draft checks once, failed pin waits for explicit retry",async()=>{
  let calls=0;
  const temporary:typeof fetch=async()=>{calls++;throw new DOMException("timeout","TimeoutError");};
  const failed=await locateDraft(draft,draft,temporary);
  assert.equal(failed.restaurantPin,null);
  assert.equal(calls,1);
  const autosaved=await locateDraft({...failed,name:"New title"},failed,temporary);
  assert.equal(autosaved.restaurantPin,null);
  assert.equal(calls,1);
  const recovered=await locateDraft(autosaved,autosaved,async()=>{calls++;return fake(match)("https://example.invalid");},true);
  assert.equal(recovered.restaurantPin?.lat,33.15);
  assert.equal(calls,2);
  assert.equal((await locateDraft(recovered,recovered,temporary,true)).restaurantPin?.lat,33.15);
  assert.equal(calls,2);
  assert.equal(failed.restaurantPin,null);
});
