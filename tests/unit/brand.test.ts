import test from "node:test";
import assert from "node:assert/strict";
import {brandRGB,brandOnDark} from "../../lib/brand";
test("[#520 RD-01] [#482 RD-01] D-1 D-7 T-5 reject retired brand colors in every source format",async()=>{
  const file="../../scripts/brand-check.mjs";
  const {violations}=await import(file);
  for(const color of ["#F93A25","#e5321D80","#E0182d00","rgb(249, 58, 37)","rgba(229,50,29,0.3)",
    "rgb(224 24 45 / 55%)","#e0311f","#D4180F","#ed2516","#E10600","rgb(225, 6, 0)"]){
    assert.equal(violations("background:"+color).length,1,color);
  }
  assert.deepEqual(brandRGB,[229,9,20]);
  assert.equal(brandOnDark,"rgb(238, 95, 102)");
  assert.equal(violations("#E50914",true).length,1);
  assert.deepEqual(violations("#ffda75 #000 #fff #fbf3ea"),[]);
});
test("[#523 RD-01] [#523 RD-02] [#523 RD-03] D-1 D-7 T-5 exact Dec 30 originals and all brand pixels",async()=>{
  const file="../../scripts/brand-check.mjs";
  const {inspect}=await import(file);
  await inspect(false);
});
