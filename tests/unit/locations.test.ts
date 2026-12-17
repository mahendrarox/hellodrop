import {startingPlace} from "../../lib/feed/starting-place";
import test from "node:test";
import assert from "node:assert/strict";
import { cities,findCity,metroOf,metros,states,miles,closest,nearby,type Place } from "../../lib/feed/locations";
import { browseSlides,FIXTURE_NOW,readPreview } from "../../lib/feed/fixtures";
import { dropPath } from "../../lib/feed/navigation";

const inventory=browseSlides(FIXTURE_NOW);
const place:Place={city:findCity("frisco")!,range:"10",source:"saved"};
test("[#333 RD-01] RT-8 L-8 T-2 saved city wins, estimate is bounded and default is explicit",()=>{
  const headers=new Headers({"x-vercel-ip-country":"US","x-vercel-ip-country-region":"TX","x-vercel-ip-city":"Fort%20Worth"});
  assert.equal(startingPlace(null,null,headers).city.slug,"fort-worth");
  assert.equal(startingPlace("frisco","5",headers).range,"5");
  assert.equal(startingPlace("frisco","5",headers).city.slug,"frisco");
  headers.set("x-vercel-ip-city","Unknown");
  headers.set("x-vercel-ip-latitude","33.24");headers.set("x-vercel-ip-longitude","-96.81");
  assert.deepEqual(startingPlace("bad","metro",headers),{city:findCity("prosper"),source:"estimate",range:"10"});
  headers.set("x-vercel-ip-country-region","CA");
  assert.equal(startingPlace(undefined,null,headers).source,"default");
  assert.equal(closest({lat:0,lng:0}),undefined);
  assert.equal(startingPlace("dallas","999",headers).range,"10");
});

test("[#333 RD-02] D-41 T-16 T-88 city and metro relationships, cross-city distances, no outliers",()=>{
  assert.equal(new Set(cities.map(c=>c.slug)).size,cities.length);
  for(const c of cities)assert.equal(states.filter(s=>s.id===metroOf(c).state).length,1);
  for(const m of metros){
    const list=cities.filter(c=>c.metro===m.id);
    assert.ok(list.length>1);assert.ok(list.some(c=>c.slug===m.hub));
  }
  const near=nearby(inventory,{...place,range:"5"});
  assert.ok(near.some(s=>s.area.slug==="prosper"));
  assert.ok(!near.some(s=>s.restaurant.slug==="saffron-table"));
  assert.ok(nearby(inventory,place).some(s=>s.restaurant.slug==="saffron-table"));
  const dfw=nearby(inventory,{...place,range:"metro"});
  assert.ok(dfw.some(s=>s.area.slug==="fort-worth"));
  assert.ok(dfw.every(s=>findCity(s.area.slug)?.metro==="dfw"));
  const distance=miles(place.city,findCity("prosper")!);
  assert.ok(distance>6&&distance<7);
  assert.equal(nearby(inventory,{...place,city:findCity("arlington")!}).length,0);
  assert.equal(nearby([{...near[0],restaurant:{...near[0].restaurant,lat:null}}],place).length,0);
});

test("[#333 RD-01] T-2 T-15 every Texas sample has an independent shareable dish",()=>{
  const seen=new Set<string>();
  for(const slide of inventory)for(const entry of slide.drops){
    assert.equal(seen.has(entry.drop.id),false);seen.add(entry.drop.id);
    const [,area,restaurant,drop]=dropPath(slide,entry).split("/");
    const result=readPreview({kind:"route",area,restaurant,drop});
    assert.equal(result.kind,"view");
    if(result.kind==="view"){
      assert.equal(result.view.selectedDrop,entry.drop.id);
      assert.equal(result.view.snapshot.slides[0].restaurant.id,restaurant);
    }
  }
});
