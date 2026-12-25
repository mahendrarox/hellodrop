import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calculateDrop, restateDrop} from '../../lib/money/calculator.ts';
import type {Order, Terms, Debt, Outcome} from '../../lib/money/calculator.ts';

// Independent reference model for bounded fixtures: amounts fit exactly in JS Number.
// Derive order shares by counting higher-ranked remainders, and payout collections
// from cumulative debt thresholds. Neither algorithm calls a production helper.
const refundStates = new Set<Outcome>(['restaurantRefund','latePayment','goodwill','helloDropError','lostDispute']);
const paidFoodStates = new Set<Outcome>(['pickedUp','noShow','goodwill','helloDropError','lostDispute']);
type Inputs = {restaurantCredit:number; costDeduction:number; previouslyTransferred:number; previouslyTransferredTax:number;
  wholeDropCancelled:boolean; remitter:'restaurant'|'helloDrop'; olderDebts:Debt[]};

function reference(t:Terms, before:Order[], after:Order[], x:Inputs) {
  function parts(o:Order) {
    const base=t.price*o.units;
    const tax=Math.round(base*t.tax.rate/(t.tax.mode==='included'?10000+t.tax.rate:10000));
    const food=t.tax.mode==='included'?base-tax:base;
    return {food,tax,charged:food+tax};
  }
  const eligible=before.filter(o=>paidFoodStates.has(o.outcome)).sort((a,b)=>a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const products=eligible.map(o=>parts(o).food*t.commissionRate);
  const sum=(a:number[])=>a.reduce((s,n)=>s+n,0);
  const extras=Math.round(sum(products)/10000)-sum(products.map(n=>Math.floor(n/10000)));
  const commissions=products.map((n,i)=>Math.floor(n/10000)+Number(products.filter((other,j)=>
    other%10000>n%10000 || (other%10000===n%10000&&j<i)).length<extras));
  const proceeds=sum(eligible.map(o=>parts(o).food))-sum(commissions);
  const fee=t.restaurantFee;
  const limit=fee.shortfall==='waive'?proceeds:Infinity;
  const fixed=fee.mode==='drop'?Math.min(limit,fee.cents):0;
  const orderFees=eligible.map((_,i)=>fee.mode==='order'?Math.min(fee.cents,Math.max(0,limit-i*fee.cents)):0);

  let payments=0,refunds=0,foodPayout=0,influencer=0,stripe=0,dispute=0,tax=0,commission=0;
  let merchantDispute=0,merchantStripe=0,merchantTax=0,platformRefundCost=0,charged=fixed;
  for (const o of after) {
    const q=parts(o), index=eligible.findIndex(e=>e.id===o.id);
    payments+=q.charged;
    const provider=o.actualStripeFee??(Math.round(q.charged*t.stripeRate/10000)+t.stripeFlat);
    stripe+=provider;
    const disputeCost = (o.disputeFee ?? 0) + sum([...(o.additionalDisputeFees ?? [])]);
    dispute += disputeCost;
    if (t.restaurantRefundDisputePayer === 'restaurant' && o.outcome === 'restaurantRefund') merchantDispute += disputeCost;
    if (paidFoodStates.has(o.outcome)) {
      foodPayout+=q.food-commissions[index];
      commission+=commissions[index];
      charged+=orderFees[index];
    }
    if (o.outcome==='pickedUp'&&o.influencer) {
      influencer+='percent' in o.influencer?Math.round(q.food*o.influencer.percent/10000):o.influencer.fixed;
    }
    if (refundStates.has(o.outcome)) refunds+=q.charged;
    if (!refundStates.has(o.outcome)||o.reverseTax===false) tax+=q.tax;
    switch(o.outcome) {
      case 'restaurantRefund':
        merchantStripe+=o.restaurantPaysStripe?provider:0;
        merchantTax+=o.reverseTax===false?q.tax:0;
        break;
      case 'latePayment':
        platformRefundCost+=o.reverseTax===false?q.tax:0;
        break;
      case 'lostDispute':
        // falls through: honored food is paid by HelloDrop on all these refunds
      case 'helloDropError':
      case 'goodwill':
        platformRefundCost+=q.food+(o.reverseTax===false?q.tax:0);
    }
  }
  if(x.wholeDropCancelled) charged=0;
  const taxCash=x.remitter==='restaurant'?tax:0;
  const taxTransfer=Math.max(0,taxCash-x.previouslyTransferredTax);
  const taxClawback=Math.max(0,x.previouslyTransferredTax-taxCash);
  const costs=merchantDispute+merchantStripe+merchantTax+x.costDeduction;
  const restaurant=foodPayout+x.restaurantCredit-charged-costs;
  const helloDrop=commission+charged-influencer-stripe+merchantStripe+merchantDispute-dispute-platformRefundCost-x.restaurantCredit+x.costDeduction;
  const difference=payments-refunds-restaurant-influencer-stripe-dispute-tax-helloDrop;
  const available=foodPayout+x.restaurantCredit-x.previouslyTransferred;
  const feeDebt=Math.max(0,charged-Math.max(0,available));
  const older=[...x.olderDebts].sort((a,b)=>a.incurredAt-b.incurredAt);
  let preceding=charged;
  const remainingDebts=older.map(d=>{
    const cents=Math.max(0,d.cents-Math.max(0,available-preceding));
    preceding+=d.cents;
    return {...d,cents};
  }).filter(d=>d.cents);
  const costDebt=Math.max(0,costs+taxClawback-Math.max(0,available-preceding))+Math.max(0,-available);
  const owed=feeDebt+costDebt+sum(remainingDebts.map(d=>d.cents));
  const transfer=Math.max(0,available-preceding-costs-taxClawback);
  return {totals:{payments,refunds,restaurant,influencer,stripe,dispute,tax,helloDrop,difference,
    charged,transfer,taxTransfer,owed,feeDebt,costDebt,remainingDebts}, commissions:eligible.map((o,i)=>({id:o.id,food:parts(o).food,commission:commissions[i]})),
    orderFees:!x.wholeDropCancelled&&fee.mode==='order'?eligible.map((o,i)=>({id:o.id,cents:orderFees[i]})):[],flatFee:x.wholeDropCancelled?0:fixed};
}

test('[#430 RD-03] 10,000 reproducible mixed Drops against independent amount-by-amount oracle',()=>{
  let seed=431;
  function next(n:number) {seed=(Math.imul(seed,1664525)+1013904223)>>>0;return Math.floor(seed/4294967296*n);}
  const states:Outcome[]=['pickedUp','noShow','restaurantRefund','latePayment','goodwill','helloDropError','lostDispute'];
  for(let i=0;i<10000;i++){
    const t:Terms={price:(5+next(196))*100,tax:{rate:next(1601),mode:next(2)?'added':'included'},
      stripeRate:290,stripeFlat:30,commissionRate:next(3001),
      restaurantFee:{mode:(['none','order','drop'] as const)[next(3)],shortfall:next(2)?'carry':'waive',cents:next(18000)}};
    t.restaurantRefundDisputePayer = next(2) ? 'restaurant' : 'helloDrop';
    const before:Order[]=Array.from({length:1+next(8)},(_,j)=>({id:(j % 2 ? 'Order-' : 'order-') + (j * 10 + i),units:1+next(4),outcome:states[next(7)],
      actualStripeFee:next(2)?undefined:next(400),influencer:next(2)?{percent:next(501)}:{fixed:next(501)},
      restaurantPaysStripe:!!next(2),reverseTax:!!next(2),disputeFee:next(2000),additionalDisputeFees:next(2)?[next(600),next(300)]:[]}));
    const after=before.map(o=>paidFoodStates.has(o.outcome)&&next(3)===0?{...o,outcome:'restaurantRefund' as const}:o);
    if (next(2)) after.push({id:'new-late',units:1+next(4),outcome:'latePayment',actualStripeFee:next(250),reverseTax:!!next(2)});
    const x:Inputs={restaurantCredit:next(400),costDeduction:next(500),previouslyTransferred:next(4000),previouslyTransferredTax:0,
      wholeDropCancelled:next(5)===0,remitter:next(2)?'restaurant':'helloDrop',olderDebts:[
        {id:'new',incurredAt:2,cents:next(1000)},{id:'old',incurredAt:1,cents:next(1000)}]};
    const first=calculateDrop(t,before,x);
    const amended={...x,wholeDropCancelled:x.wholeDropCancelled||next(4)===0,restaurantCredit:next(700),
      previouslyTransferred:x.previouslyTransferred+first.transfer, previouslyTransferredTax:
        x.remitter==='helloDrop'?0:i%3===0?next(first.taxTransfer+1):i%3===1?first.taxTransfer+next(9000):first.taxTransfer};
    const stored=JSON.parse(JSON.stringify(first.snapshot));
    for(const [orders,result,options] of [[before,first,x],[after,restateDrop(t,after,stored,amended),amended]] as const){
      const expected=reference(t,before,orders,options);
      const {snapshot,...totals}=result;
      assert.deepEqual(totals,expected.totals,'generated run '+i);
      assert.deepEqual([...snapshot.allocations].sort((a,b)=>a.id < b.id ? -1 : a.id > b.id ? 1 : 0),expected.commissions);
      assert.equal(snapshot.remitter,x.remitter);
      assert.equal(snapshot.cancelled,x.wholeDropCancelled);
      assert.equal(snapshot.feesWaivedAfterSettlement,options===x || !options.wholeDropCancelled ? undefined : true);
      assert.deepEqual(snapshot.perOrderFees,reference(t,before,before,x).orderFees);
      assert.equal(snapshot.flatFee,reference(t,before,before,x).flatFee);
    }
  }
});
