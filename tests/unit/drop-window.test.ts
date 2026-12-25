import {test} from "node:test";
import assert from "node:assert/strict";
import {fixtureTables} from "../../lib/feed/fixtures";
import {remaining,runWindow,timeParts} from "../../lib/feed/window";

test("[#409 RD-01] D-13 D-45 T-5 T-72 clock groups round up until the boundary",()=>{
  assert.deepEqual(timeParts(40521000),["00","11","15","21"]);
  assert.deepEqual(timeParts(86400001),["01","00","00","01"]);
  assert.deepEqual(timeParts(1),["00","00","00","01"]);
  for(const n of [0,-1,NaN,Infinity])assert.equal(timeParts(n),null);
  assert.equal(remaining({asOf:500,closesAt:3500},1500),1500);
});

test("[#409 RD-01] D-13 D-45 T-5 T-72 scheduled to live and then no clock",()=>{
  const r=fixtureTables.drop_runs[0];
  const start=Date.parse(r.opens_at),end=Date.parse(r.closes_at);
  assert.deepEqual(runWindow(r,start-1),{label:"Opens in",ms:1});
  assert.deepEqual(runWindow(r,start),{label:"Closes in",ms:end-start});
  assert.equal(runWindow(r,end),null);
  for(const patch of [{cancelled_at:r.opens_at},{approved_at:null},{paid_units:r.quantity},
    {held_units:r.quantity},{closes_at:"bad"}])assert.equal(runWindow({...r,...patch},start),null);
});
