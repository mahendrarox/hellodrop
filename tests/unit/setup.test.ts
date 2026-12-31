import {test} from "node:test";
import assert from "node:assert/strict";
import {destination} from "../../lib/simulation/access";
import {empty, toggle, instant, latestCutoff, issues, priceFor, type Draft} from "../../lib/drops/setup";

const box:Draft={...empty,poster:"photo",opens:"2030-07-01T10:00",address:"123 Sample St",city:"Prosper",restaurant:"Test kitchen",name:"Taco Family Box",contents:"12 tacos",
  feeds:"4",contains:["Wheat"],price:"25",stock:"20",unit:"box",plural:"boxes",limit:"2",
  date:"2030-07-04",start:"18:00",end:"20:00",prep:"30",phone:"2145550100",tax:"0"};

test("[#437 RD-01] S-3 X-7 T-33 setup has one exact Studio destination",()=>{
  assert.equal(destination("/studio/drops/setup"),"studio");
  assert.equal(destination("/studio/drops/setup/other"),undefined);
});
test("[#437 RD-02] R-1 D-1 T-5 validate the offer, servings and allergen choice",()=>{
  assert.deepEqual(issues(box,0),["","","",""]);
  assert.deepEqual(toggle(["None declared"],"Milk"),["Milk"]);
  assert.deepEqual(toggle(["Wheat","Milk"],"None declared"),["None declared"]);
  assert.deepEqual(toggle(["Milk"],"Milk"),[]);
  for(const patch of [{name:"AN OFFER"},{contains:[]},{restaurant:" "},{feeds:"1.2"},{contents:""}])
    assert.ok(issues({...box,...patch},0)[0]);
  for(const patch of [{stock:"501"},{stock:"4"},{price:"5.5"},{price:"751"},{limit:"0"},{unit:""}])
    assert.ok(issues({...box,...patch},0)[1]);
});
test("[#530 RD-01] D-1 R-1 T-5 Studio price, quantity and per-phone boundaries",()=>{
  for(const price of ["5","200","249","750"])
    for(const stock of ["5","200","300"])
      assert.equal(issues({...box,price,stock,limit:"4"},0)[1],"");
  for(const patch of [{price:"4"},{price:"751"},{price:"249.50"},{stock:"4"},{stock:"301"},{stock:"5.5"},{limit:"5"}])
    assert.ok(issues({...box,...patch},0)[1]);
});
test("[#437 RD-02] R-1 T-5 Central cutoff uses elapsed time and rejects ambiguous hours",()=>{
  const cutoff=Date.parse("2030-07-04T22:15Z");
  assert.equal(latestCutoff(box),cutoff);
  assert.equal(issues(box,cutoff-1)[2],"");
  assert.ok(issues(box,cutoff)[2]);
  assert.ok(issues(box,cutoff+1)[2]);
  assert.equal(instant("2027-03-14","02:30"),null);
  assert.equal(instant("2027-11-07","01:30"),null);
  assert.equal(instant("2027-02-30","12:00"),null);
  assert.ok(issues({...box,end:"17:59"},0)[2]);
});
test("[#437 RD-03] P-1 C-3 R-13 exact preview amounts, both limits and tax modes",()=>{
  assert.equal(priceFor(box,2)?.total,5000);
  assert.equal(priceFor(box,3),null);
  assert.equal(priceFor({...box,price:"24",limit:"1"},1)?.total,2400);
  assert.equal(priceFor({...box,limit:"1"},2),null);
  assert.deepEqual(priceFor({...box,tax:"8.25"},1),{food:2500,tax:206,total:2706});
  assert.deepEqual(priceFor({...box,tax:"8.25",mode:"included"},1),{food:2309,tax:191,total:2500});
  for(const tax of ["", "-1", "8.251", "101"]) assert.equal(priceFor({...box,tax},1),null);
});

test("[#437 RD-02] R-1 D-1 reject padded quantities and misplaced phone punctuation",()=>{
  for (const patch of [{feeds:"04"},{price:"025"},{stock:"020"},{prep:"030"},{limit:"02"}])
    assert.ok(issues({...box,...patch},0).some(Boolean));
  assert.equal(priceFor({...box,price:"025"},1),null);
  assert.equal(issues({...box,prep:"0"},0)[2],"");
  for (const phone of ["+1 (214) 555-0100","214.555.0100","12145550100","2145550100"])
    assert.equal(issues({...box,phone},0)[2],"");
  for (const phone of ["++12145550100","+2145550100","214)5550100","214..5550100","214+5550100","2145550100+"])
    assert.ok(issues({...box,phone},0)[2]);
});
