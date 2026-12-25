import {test} from "node:test";
import assert from "node:assert/strict";
import {browseSlides,FIXTURE_NOW,readPreview} from "../../lib/feed/fixtures";
import {findCity,nearby,distanceTo,type Place} from "../../lib/feed/locations";

test("[#395 RD-02] D-14 F-18 T-3 T-16 pickup pins, full precision boundaries and counts agree with preview",()=>{
  const inventory=browseSlides(FIXTURE_NOW);
  for(const [range,restaurants,drops] of [["5",5,6],["10",7,8],["metro",11,12]] as const){
    const place:Place={city:findCity("prosper")!,range,source:"saved"};
    const result=readPreview({kind:"nearby",place});
    assert.ok(result.kind==="view");
    const {slides}=result.view.snapshot;
    assert.deepEqual(slides,nearby(inventory,place));
    assert.equal(slides.length,restaurants);
    assert.equal(new Set(slides.flatMap(s=>s.drops.map(d=>d.drop.id))).size,drops);
    if(range==="metro")continue;
    assert.ok(slides.every(s=>distanceTo(s,place)<=Number(range)));
    const pins=[-.001,.001].map(offset=>({...slides[0],restaurant:{...slides[0].restaurant,
      lat:place.city.lat+(Number(range)+offset)*180/(Math.PI*3958.76),lng:place.city.lng}}));
    assert.deepEqual(nearby(pins,place),[pins[0]]);
  }
});
