import test from "node:test";
import assert from "node:assert/strict";
import {startingPlace} from "../../lib/feed/starting-place";
import {distanceLabel,devicePlace,nearby} from "../../lib/feed/locations";
import {browseSlides,FIXTURE_NOW} from "../../lib/feed/fixtures";

const inventory=browseSlides(FIXTURE_NOW);
const network=(name="Frisco",zip="75033",lat="33.201234",lng="-96.811111")=>new Headers({
  "x-vercel-ip-country":"US","x-vercel-ip-country-region":"TX",
  "x-vercel-ip-city":name,"x-vercel-ip-postal-code":zip,
  "x-vercel-ip-latitude":lat,"x-vercel-ip-longitude":lng,
});

test("[#336 RD-01] RT-8 T-2 postal area, coordinates and manual city follow a conservative order",()=>{
  const headers=network();
  const area=startingPlace(null,null,headers);
  assert.equal(area.city.slug,"frisco");
  assert.deepEqual(area.point,{lat:33.2,lng:-96.81});
  assert.equal(JSON.stringify(area).includes("75033"),false);
  const saved=startingPlace("austin","5",headers);
  assert.equal(saved.city.slug,"austin");assert.equal(saved.source,"saved");
  assert.equal(saved.range,"5");assert.equal(saved.point,undefined);
  const postal=startingPlace(null,null,network("","75078","",""));
  assert.equal(postal.city.slug,"prosper");
  assert.deepEqual(postal.point,{lat:33.24,lng:-96.81});
  assert.deepEqual(startingPlace(null,null,network("Frisco","")).point,area.point);
});

test("[#336 RD-01] L-8 T-15 mismatched, malformed and unsupported hints never manufacture a precise location",()=>{
  const cross=network("Frisco","77002");
  const conflict=network("Frisco","75033","33.073","-96.79");
  for(const h of [cross,conflict,network("Frisco","75078","30.267","-97.743"),network("Frisco","abc","  ","NaN")]){
    const place=startingPlace(undefined,"50",h);
    assert.equal(place.city.slug,"frisco");assert.equal(place.range,"10");assert.equal(place.point,undefined);
  }
  const out=network();out.set("x-vercel-ip-country-region","CA");
  assert.equal(startingPlace(null,null,out).source,"default");
  assert.equal(startingPlace(null,null,network("unknown","12345","91","181")).source,"default");
});

test("[#336 RD-02] D-15 T-3 a north Frisco estimate includes Prosper without claiming GPS accuracy",()=>{
  const area=startingPlace(null,"5",network());
  const matches=nearby(inventory,area);
  assert.equal(matches[0].restaurant.slug,"curry-leaf");
  const saffron=matches.find(s=>s.restaurant.slug==="saffron-table")!;
  assert.ok(saffron);
  assert.equal(distanceLabel(saffron,area),"~2 mi from your area");
  const city=startingPlace("frisco","5",network());
  assert.equal(nearby(inventory,city).includes(saffron),false);
  assert.match(distanceLabel(saffron,city),/mi from central Frisco$/);
});

test("[#336 RD-03] D-41 T-88 only accurate and supported device fixes receive personal wording",()=>{
  const input={latitude:33.22345,longitude:-96.80678,accuracy:35};
  for(const accuracy of [NaN,-1,151,3200])assert.equal(devicePlace({...input,accuracy},"5"),undefined);
  assert.equal(devicePlace({...input,latitude:0},"10"),undefined);
  const place=devicePlace(input,"5")!;
  assert.equal(place.range,"5");assert.equal(place.city.slug,"prosper");
  assert.equal(distanceLabel(nearby(inventory,place)[0],place),"~0.5 mi from you");
});
