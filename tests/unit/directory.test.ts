import {test} from "node:test";
import assert from "node:assert/strict";
import {privatePath,exactArea} from "../../lib/drops/private-path";
import {directory,resolveRestaurant} from "../../lib/feed/directory";
import {fixtureTables as f} from "../../lib/feed/fixtures";

test("[#566 RD-03] D-1 T-73 unknown pickup cities retain a neutral exact link and support the legacy prefix",()=>{
  const pin=privatePath("Unknown City","d",4);
  assert.equal(pin.path,"/other-city/studio/drop-d-4");
  assert.ok(exactArea("prosper",pin.area));
  assert.ok(!exactArea("prosper","frisco"));
  assert.equal(privatePath("Frisco","d",4).area,"frisco");
});
test("[#566 RD-01] [#566 RD-04] D-1 T-73 separate counters never merge by name or silently select another dish",()=>{
  const card=(address:string,slug:string)=>({area:f.areas[0],cuisine:f.cuisines[0],
    restaurant:{...f.restaurants[0],name:"Saffron Table",address},
    drops:[{drop:{...f.drops[0],slug},run:{...f.drop_runs[0],id:slug,short_name:slug}}]});
  const a=card("A","biryani"),b=card("B","thali");
  assert.equal(directory([a,b]).length,2);
  assert.equal(resolveRestaurant([a,b],"frisco","saffron-table"),undefined);
  assert.equal(resolveRestaurant([a],"frisco","saffron-table","thali"),undefined);
  assert.equal(resolveRestaurant([a],"prosper","saffron-table"),undefined);
});
