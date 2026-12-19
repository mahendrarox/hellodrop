import test from "node:test";
import assert from "node:assert/strict";
import {availabilityCue,anonymous,presentFace,type FaceSettings} from "../../lib/feed/face";
import {FIXTURE_NOW,fixtureView} from "../../lib/feed/fixtures";
import {previewSummary} from "../../lib/feed/preview-food";
import {cuisineGroups,restaurantScopes,mainRestaurants} from "../../lib/feed/cuisines";
import {startingPlace} from "../../lib/feed/starting-place";
import {dropPath} from "../../lib/feed/navigation";
import {POST as saveArea} from "../../app/p1a-preview/area/route";

const on:FaceSettings={livePayments:"on",claimsPaused:false,dropListEnabled:true};
const off:FaceSettings={...on,livePayments:"off"};
const slides=fixtureView("motion").snapshot.slides;
const find=(id:string)=>slides.flatMap(s=>s.drops).find(d=>d.drop.id===id)!.run;
const zone="America/Chicago";
const f=(id:string,settings=on,now=FIXTURE_NOW)=>presentFace(find(id),now,zone,settings,anonymous);

test("[v9 DN-03 T-DN-03] run-state cue is honest, no new CTA logic",()=>{
  const live=f("biryani");
  assert.deepEqual(availabilityCue(live,on),{kind:"live",label:"Live",pulse:true});
  assert.equal(live.price,"$32");assert.equal(live.fact,"9 left");
  assert.equal(live.action,"Claim for $32");
  assert.deepEqual(availabilityCue(f("pizza"),on),{kind:"upcoming",label:"Coming soon",pulse:false});
  assert.deepEqual(availabilityCue(f("biryani",off),off,true),{kind:"preview",label:"Live preview",pulse:true});
  assert.equal(f("biryani",off).action,"Back soon");
  assert.equal(availabilityCue(f("biryani",off),off),null);
  const paused={...on,claimsPaused:true};
  assert.deepEqual(availabilityCue(f("biryani",paused),paused,true),{kind:"paused",label:"Paused",pulse:false});
  const owner={...on,livePayments:"owner_only" as const};
  assert.equal(availabilityCue(f("biryani",owner),owner),null);
  assert.equal(availabilityCue(f("dim-sum"),on),null);
  const r=find("biryani");
  assert.equal(availabilityCue(presentFace(r,Date.parse(r.closes_at),zone,on),on),null);
  const held={...r,held_units:r.quantity-r.paid_units};
  assert.equal(availabilityCue(presentFace(held,FIXTURE_NOW,zone,on),on)?.pulse,false);
  assert.equal(availabilityCue(presentFace(held,FIXTURE_NOW,zone,off),off,true)?.pulse,false);
  // A scheduled run moves into Live exactly on open (server-derived).
  const scheduled=find("pizza");
  assert.equal(availabilityCue(presentFace(scheduled,Date.parse(scheduled.opens_at),zone,on),on)?.kind,"live");
});
test("[v9 DN-02 T-DN-02] chooser preserves cuisine, includes every restaurant once across scope",()=>{
  const groups=cuisineGroups(slides);
  const indian=groups.find(g=>g.cuisine.label==="Indian")!;
  const [scope,all]=restaurantScopes(slides,indian);
  assert.equal(scope.label,"Indian restaurants");assert.equal(scope.restaurants.length,4);
  assert.equal(all.kind,"all");assert.equal(all.restaurants.length,7);
  assert.equal(new Set(all.restaurants.map(s=>s.restaurant.id)).size,7);
  assert.equal(scope.restaurants.flatMap(s=>s.drops).length,5);
  const pizza=groups.find(g=>g.cuisine.label==="Pizza")!;
  assert.equal(restaurantScopes(slides,pizza)[0].kind,"all");
  assert.deepEqual(restaurantScopes([slides[0]],undefined),[]);
  assert.equal(restaurantScopes(indian.restaurants,indian).length,1);
  // A restaurant outside the capped main feed can be explicitly pinned.
  const more=Array.from({length:9},(_,i)=>({...slides[0],restaurant:{...slides[0].restaurant,id:String(i)}}));
  assert.equal(restaurantScopes(more,undefined)[0].restaurants.length,9);
  assert.ok(mainRestaurants(more,"8").some(s=>s.restaurant.id==="8"));
});
test("[v9 DN-01 DN-04 T-DN-01 T-DN-04] saved area wins; navigation only writes market preferences",async()=>{
  const previous=process.env.HELLODROP_ENV,legacy=process.env.DEALSPRO_ENV;
  process.env.HELLODROP_ENV="staging";delete process.env.DEALSPRO_ENV;
  try{
    const body=new URLSearchParams({mode:"browse",area:"prosper",range:"10"});
    const req=new Request("https://local.example.invalid/p1a-preview/area",{method:"POST",body,headers:{cookie:"synthetic_referral=test-visit"}});
    const result=await saveArea(req);
    assert.equal(result.status,204);
    const headers=result.headers.get("set-cookie")??"";
    assert.match(headers,/p1a_last_area=prosper/);
    assert.match(headers,/p1a_range=10/);
    assert.match(headers,/HttpOnly/i);assert.match(headers,/Secure/i);assert.match(headers,/SameSite=lax/i);
    assert.doesNotMatch(headers,/synthetic_referral|attribution|creator|visit_id|customer/i);
    const start=startingPlace("prosper","10",new Headers({"x-vercel-ip-country":"US","x-vercel-ip-country-region":"TX","x-vercel-ip-city":"Frisco"}));
    assert.equal(start.city.slug,"prosper");assert.equal(start.source,"saved");
    const indian=slides.find(s=>s.restaurant.slug==="saffron-table")!;
    assert.match(dropPath(indian,indian.drops[0]),/^\/prosper\/saffron-table\//);
    // A route is a plain navigation target; neither browsing scope nor
    // preference POST creates a referral event or rewrites the referral cookie.
    assert.equal(req.headers.get("cookie"),"synthetic_referral=test-visit");
  }finally{
    if(previous===undefined)delete process.env.HELLODROP_ENV; else process.env.HELLODROP_ENV=previous;
    if(legacy===undefined)delete process.env.DEALSPRO_ENV; else process.env.DEALSPRO_ENV=legacy;
  }
});

test("[#346 RD-01] DN-5 T-DN-05 portion comes from the matching dish and never a fallback",()=>{
  const portions={taco:"4–6", thali:"2", biryani:"4", "goat-biryani":"3",
    "paneer-pulav":"2", "egg-biryani":"2", pizza:"4", "dim-sum":"2"};
  for (const [id,serves] of Object.entries(portions)){
    const summary=previewSummary(find(id));
    assert.ok(summary?.dish);
    assert.equal(summary.serves,serves);
    assert.doesNotMatch(summary.dish,/\$|%|discount|exclusive|hurry|only/i);
  }
  for (const poster_url of ["/feed-preview/thali.webp","/p1a-fixtures/biryani.webp",""])
    assert.equal(previewSummary({...find("biryani"),poster_url}),undefined);
});
