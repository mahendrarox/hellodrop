import {test} from "node:test";
import assert from "node:assert/strict";
import {privatePath,exactArea} from "../../lib/drops/private-path";
import {directory,nearCity,resolveRestaurant} from "../../lib/feed/directory";
import {fixtureTables as f} from "../../lib/feed/fixtures";
import {findCity} from "../../lib/feed/locations";
import {packLabels} from "../../lib/feed/market-packs";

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
test("[#566 RD-03] [#566 RD-04] D-1 T-73 a stable dish link opens the current run and ended Drops leave the tabs",()=>{
  const now=Date.parse("2027-01-08T18:00:00Z"),H=3600000;
  const card=(id:string,name:string,opens:number,closes:number,state="open",short:string|null=null)=>({area:f.areas[0],cuisine:f.cuisines[0],
    restaurant:{...f.restaurants[0],name:"Saffron Table",address:"1 Main St"},
    drops:[{drop:{...f.drops[0],slug:id},run:{...f.drop_runs[0],id,name,short_name:short,cancelled_at:null,initialAvailability:state,
      opens_at:new Date(now+opens*H).toISOString(),closes_at:new Date(now+closes*H).toISOString(),
      use_starts_at:new Date(now+(closes+2)*H).toISOString(),use_ends_at:new Date(now+(closes+4)*H).toISOString()}}]});
  const old=card("old","Biryani",-200,-160,"closed"),open=card("open","Biryani",-1,20),next=card("next","Biryani",30,60,"closed"),thali=card("thali","Thali",-1,10);
  const link=(cards:ReturnType<typeof card>[],drop?:string)=>resolveRestaurant(cards,f.areas[0].slug,"saffron-table",drop,now);
  assert.equal(link([old,next,open,thali],"biryani")?.selectedRun,"open");
  assert.equal(link([old,next],"biryani")?.selectedRun,"next");
  assert.equal(link([old],"biryani")?.selectedRun,"old");
  assert.deepEqual(link([old,open,thali])?.drops.map(d=>d.run.id),["open","thali"]);
  assert.equal(link([old,open,thali])?.selectedRun,"thali");
  assert.equal(link([card("a","Chicken Biryani",-1,9,"open","Biryani"),card("b","Goat Biryani",-1,8,"open","Biryani")],"biryani"),undefined);
  const sat=card("sat","Thali",-1,26),sun=card("sun","Thali",-1,50);
  assert.deepEqual(packLabels([sat,sun].map(c=>c.drops[0]),"America/Chicago"),["Thali · Sat","Thali · Sun"]);
});
test("[#566 RD-03] D-1 T-73 a city lists nearby Drops with or without a saved map location",()=>{
  const at=(slug:string,lat?:number,lng?:number)=>({area:{...f.areas[0],slug},cuisine:f.cuisines[0],
    restaurant:{...f.restaurants[0],lat,lng},drops:[{drop:f.drops[0],run:f.drop_runs[0]}]}) as Parameters<typeof nearCity>[0];
  const prosper=findCity("prosper")!,austin=findCity("austin")!;
  assert.ok(nearCity(at("frisco"),prosper));
  assert.ok(!nearCity(at("round-rock"),prosper));
  assert.ok(!nearCity(at("other-city"),prosper));
  assert.ok(!nearCity(at("frisco",austin.lat,austin.lng),prosper));
});

import {neutralExact} from "../../lib/drops/private-path";
import {openAlternative} from "../../lib/alerts/placement";
test("[#566 RD-03] D-1 T-73 Alerts recognize only neutral exact links",()=>{
  const path=privatePath("Outside","12345678-1234-1234-1234-123456789abc",3).path;
  assert.ok(neutralExact(path));
  for(const bad of ["/other-city",path+"/more",path.slice(0,-1)+"0",path.replace("studio","store")])assert.ok(!neutralExact(bad));
});
test("[#567 RD-01] D-1 T-73 sold-out tab points only to an open sibling",()=>{
  const run={id:"other",name:"Thali",initialAvailability:"open",opens_at:new Date(10).toISOString(),closes_at:new Date(20).toISOString()};
  assert.equal(openAlternative("sold_out","one",[run],10),run);
  assert.equal(openAlternative("open","one",[run],10),undefined);
  assert.equal(openAlternative("sold_out","one",[run],20),undefined);
  assert.equal(openAlternative("sold_out","one",[{...run,initialAvailability:"held"}],11),undefined);
});
