import {test} from "node:test";
import assert from "node:assert/strict";
import {empty,isDraft,issues,latestCutoff,type Draft} from "../../lib/drops/setup";
import {average,previewMoney} from "../../lib/drops/money-preview";
const sample:Draft={...empty,stock:"20",price:"32",tax:"8.25",newPay:"fixed",newRate:"1.50",
  returningPay:"percent",returningRate:"2.50",feeMode:"drop",fee:"5",address:"Test St",city:"Prosper",
  date:"2099-07-04",start:"18:00",end:"20:00",prep:"60",phone:"2145550100",opens:"2099-07-03T09:00"};
test("[#437 RD-02] R-1 cutoff can only move earlier and must follow open",()=>{
  assert.equal(issues({...sample,cutoff:"2099-07-04T16:45"},0)[2],"");
  assert.equal(issues({...sample,cutoff:"2099-07-04T15:00"},0)[2],"");
  for(const cutoff of ["2099-07-04T16:46",sample.opens,"2099-07-01T01:00","bad"])assert.ok(issues({...sample,cutoff},0)[2]);
  assert.ok(latestCutoff(sample));
  assert.ok(isDraft(sample));
  for(const patch of [{approved:true},{feeMode:"other"},{newRate:4},{poster:"http://example.invalid"},{contains:["Egg","None declared"]}])
    assert.ok(!isDraft({...sample,...patch}));
});
test("[#437 RD-03] R-13 C-3 one and twenty orders use per-order rounding and one Drop fee",()=>{
  const {one,batch}=previewMoney(sample,"new")!;
  assert.deepEqual([one.payments,one.tax,one.restaurant,one.influencer,one.stripe,one.helloDrop],[3464,264,2220,150,130,700]);
  assert.deepEqual([batch.payments,batch.tax,batch.restaurant,batch.influencer,batch.stripe,batch.helloDrop],[69280,5280,53900,3000,2600,4500]);
  assert.equal(previewMoney(sample,"returning")!.batch.influencer,1600);
  assert.equal(previewMoney({...sample,feeMode:"order"},"new")!.batch.charged,10000);
  assert.equal(previewMoney({...sample,newRate:"12"},"new")!.batch.helloDrop<0,true);
  assert.equal(previewMoney({...sample,refundStripe:"restaurant"},"new")!.refund.owed,130);
  assert.equal(previewMoney(sample,"new")!.refund.helloDrop,-130);
  for(const mode of ["included","added"] as const)for(const remitter of ["restaurant","helloDrop"] as const){
    const r=previewMoney({...sample,mode,remitter,feeMode:"none",newPay:"none"},"new")!;
    assert.equal(r.batch.difference,0);
    assert.equal(r.batch.taxTransfer,remitter==="restaurant"?r.batch.tax:0);
  }
});
test("[#437 RD-03] R-13 full-batch average, break-even and a fixed fee masking a loss",()=>{
  const preview=previewMoney(sample,"new")!;
  assert.equal(average(preview.batch.helloDrop,20),225);
  assert.equal(average(preview.batch.restaurant,20),2695);
  assert.equal(average(-5,2),-3);
  assert.equal(preview.breakEven,1);
  assert.equal(preview.lastCovered,20);
  const loss=previewMoney({...sample,newRate:"12"},"new")!;
  assert.equal(loss.breakEven,null);
  assert.equal(loss.lastCovered,null);
  const marginal=previewMoney({...sample,newRate:"4.50"},"new")!;
  assert.equal(marginal.breakEven,1);
  assert.equal(marginal.lastCovered,5);
  assert.equal(marginal.batch.helloDrop,-1500);
});
