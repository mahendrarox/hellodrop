import test from "node:test";
import assert from "node:assert/strict";
import {browseSlides,FIXTURE_NOW} from "../../lib/feed/fixtures";
import {distanceLabel,distanceOrigin,devicePlace,findCity} from "../../lib/feed/locations";
import {startingPlace} from "../../lib/feed/starting-place";

const slides=browseSlides(FIXTURE_NOW);
const casa=slides.find(s=>s.restaurant.slug==="casa-lumbre")!;
const fallback=startingPlace(null,null,new Headers());

test("[#340 RD-01] RT-8 D-15 DS-12 T-2 T-3 show labeled miles on all pinned restaurants and compact comparisons",()=>{
  assert.equal(distanceLabel(casa,fallback),"~0.4 mi from central Frisco");
  for(const s of slides){
    const compact=distanceLabel(s,fallback,true);
    assert.match(compact,/^[~<]\d+\.\d mi$/);
    assert.equal(distanceLabel(s,fallback),compact+" from central Frisco");
  }
  assert.equal(distanceLabel({...casa,restaurant:{...casa.restaurant,lat:null}},fallback),"");
});

test("[#340 RD-02] L-8 D-41 T-15 T-88 reject inaccurate fixes before showing personal mileage",()=>{
  const point={latitude:33.22345,longitude:-96.80678,accuracy:151};
  assert.equal(devicePlace(point,"10"),undefined);
  assert.match(distanceLabel(casa,devicePlace({...point,accuracy:30},"10")!),/ mi from you$/);
});

test("[#340 RD-03] D-22 F-18 T-16 T-70 only the default reference follows the browsing city",()=>{
  const prosper=findCity("prosper")!;
  assert.match(distanceLabel(casa,distanceOrigin(fallback,prosper)!),/from central Prosper$/);
  const city=startingPlace(null,null,new Headers({"x-vercel-ip-country":"US","x-vercel-ip-country-region":"TX","x-vercel-ip-city":"Frisco"}));
  assert.equal(distanceLabel(casa,distanceOrigin(city,prosper)!),"~0.4 mi from central Frisco");
  const area={...city,point:{lat:33.2,lng:-96.81}};
  assert.equal(distanceOrigin(area,prosper),area);
  assert.match(distanceLabel(casa,area),/mi from your area$/);
});

test("[#395 RD-01] D-15 D-41 RT-8 T-2 T-88 selected search overrides unrelated estimates and late device fixes",()=>{
  const city=findCity("prosper")!;
  const away={...fallback,city:findCity("austin")!,source:"estimate" as const,point:{lat:30.27,lng:-97.74}};
  assert.equal(distanceOrigin(away,city)?.city,city);
  assert.equal(distanceOrigin(away,city)?.point,undefined);
  const search=startingPlace("prosper","5",new Headers());
  const device=devicePlace({latitude:33.21,longitude:-96.8,accuracy:20},"10")!;
  assert.equal(distanceOrigin(device,city,search),search);
  assert.equal(distanceOrigin(away,city,device),device);
});
