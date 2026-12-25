import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateDrop, allocateCommission, commissionReversal, quote, restateDrop, providerDifference } from '../../lib/money/calculator.ts';
import type { Order, Terms } from '../../lib/money/calculator.ts';

const terms: Terms = { price: 4500, tax: { rate: 825, mode: 'added' }, commissionRate: 1500,
  stripeRate: 290, stripeFlat: 30, restaurantFee: { mode: 'drop', cents: 2500, shortfall: 'waive' } };
const single: Terms = { ...terms, restaurantFee: { ...terms.restaurantFee, mode: 'none' } };
const orders: Order[] = Array.from({ length: 25 }, (_, i) => ({
  id: String(i), units: 1, outcome: i === 23 ? 'restaurantRefund' : i === 24 ? 'goodwill' : 'pickedUp',
  influencer: i < 12 ? { fixed: i < 8 ? 150 : 75 } : undefined
}));

function check(label: string, result: ReturnType<typeof calculateDrop>, expected: number[]) {
  const { payments, refunds, restaurant, influencer, stripe, dispute, tax, helloDrop, difference } = result;
  const values = [payments, refunds, restaurant, influencer, stripe, dispute, tax, helloDrop, difference];
  assert.deepEqual(values, [...expected, 0], label);
  console.log(label, values.map(n => (n / 100).toFixed(2)).join(' | '));
}

test('[#430 RD-01] P-1 C-3 order quotes and C-30 R-13 settlement fixtures', () => {
  assert.equal(quote(2500, 2, {rate: 0, mode: 'added'}).total, 5000);
  assert.equal(quote(2400, 1, {rate: 0, mode: 'included'}).total, 2400);
  assert.deepEqual(quote(4500, 1, {rate:825, mode:'included'}), {food:4157,tax:343,total:4500});
  check('25 added', calculateDrop(terms, orders), [121775,9742,89300,1500,4275,0,8533,8425]);
  check('25 no influencer', calculateDrop(terms, orders.map(o => ({...o,influencer:undefined}))), [121775,9742,89300,0,4275,0,8533,9925]);
  check('25 zero tax', calculateDrop({...terms,tax:{mode:'added',rate:0}}, orders), [112500,9000,89300,1500,4025,0,0,8675]);
  check('25 included', calculateDrop({...terms,tax:{mode:'included',rate:825}},orders), [112500,9000,82303,1500,4025,0,7889,7783]);
  const base: Order = {id:'one',units:1,outcome:'pickedUp'};
  check('5% influencer', calculateDrop(single,[{...base,influencer:{percent:500}}]),[4871,0,3825,225,171,0,371,279]);
  const paid = calculateDrop(single,[base],{remitter:'restaurant'});
  const reversed = restateDrop(single,[{...base,outcome:'restaurantRefund'}],paid.snapshot,{remitter:'restaurant',previouslyTransferred:3825,previouslyTransferredTax:371});
  assert.equal(reversed.owed, 4196);
  check('restaurant remitter refund', reversed, [4871,4871,0,0,171,0,0,-171]);
  check('honored dispute', restateDrop(single,[{...base,outcome:'lostDispute',influencer:{fixed:150},disputeFee:1500}],paid.snapshot,{previouslyTransferred:paid.transfer,previouslyTransferredTax:paid.taxTransfer}),[4871,4871,3825,0,171,1500,0,-5496]);
  check('whole cancellation', calculateDrop(terms,orders.map(o=>({...o,outcome:'restaurantRefund'})),{wholeDropCancelled:true}),[121775,121775,0,0,4275,0,0,-4275]);
});

test('[#430 RD-02] R-14 stored allocations and C-30 refund responsibility', () => {
  const allocations = allocateCommission([{id:'b',food:500},{id:'a',food:500}],10);
  assert.deepEqual(allocations.map(r=>[r.id,r.commission]),[['a',1],['b',0]]);
  for (const r of allocations) {
    assert.equal(Math.abs(commissionReversal(r,'restaurantRefund')),r.commission);
    assert.equal(commissionReversal(r,'goodwill'),0);
  }
  const base: Order = {id:'one',units:1,outcome:'pickedUp'};
  const paid = calculateDrop(single,[base]);
  for (const outcome of ['goodwill','helloDropError'] as const) {
    const refund = [{...base,outcome}];
    assert.equal(calculateDrop(single,refund).restaurant,paid.restaurant);
    assert.equal(restateDrop(single,refund,paid.snapshot).restaurant,paid.restaurant);
  }
  assert.equal(calculateDrop(single,[{...base,outcome:'restaurantRefund',restaurantPaysStripe:true}]).restaurant,-171);
  assert.equal(calculateDrop(single,[{...base,outcome:'latePayment',restaurantPaysStripe:true}]).helloDrop,-171);
  assert.equal(calculateDrop(single,[{...base,outcome:'noShow',influencer:{fixed:150}}]).influencer,0);
});

test('[#430 RD-03] R-13 R-23 adjustments, shortfall and mixed settlements', () => {
  const initial = calculateDrop(terms,orders);
  assert.equal(providerDifference(initial,{...initial,stripe:initial.stripe+1}).balanced,false);
  const credit = calculateDrop(terms,orders,{restaurantCredit:2000});
  assert.equal(credit.restaurant - initial.restaurant,2000);
  assert.equal(initial.helloDrop - credit.helloDrop,2000);
  const run = [{id:'one',units:1,outcome:'pickedUp' as const,actualStripeFee:190}];
  for (const shortfall of ['waive','carry'] as const) {
    const result = calculateDrop({...terms,restaurantFee:{mode:'order',cents:4000,shortfall}},run);
    assert.equal(result.feeDebt,shortfall === 'carry' ? 175 : 0);
    assert.equal(result.stripe,190);
    assert.equal(result.transfer,0);
  }
  for (const outcome of ['pickedUp','noShow'] as const) {
    const result = calculateDrop(single,[{...run[0],actualStripeFee:171,outcome,restaurantPaysStripe:true}]);
    assert.equal(result.restaurant,3825);
    assert.equal(result.helloDrop,504);
  }
  for (const outcome of ['goodwill','helloDropError','lostDispute'] as const) {
    const result = calculateDrop(single,[{...run[0],outcome,disputeFee:1500,influencer:{fixed:150}}]);
    assert.equal(result.influencer,0);
  }
  assert.throws(()=>calculateDrop(single,[{...run[0],outcome:'lostDispute'}]),RangeError);
  const opposing = providerDifference(initial,{...initial,payments:initial.payments+1,refunds:initial.refunds+1});
  assert.deepEqual(opposing,{balanced:false,deltas:{payments:1,refunds:1,stripe:0,dispute:0}});
});

test('[#430 RD-02] original cents and per-order fees survive round trips, flat fee survives one refund', () => {
  const pair: Order[] = ['b','a'].map(id=>({id,units:1,outcome:'pickedUp'}));
  const t = {...terms, price:500,commissionRate:10,restaurantFee:{...terms.restaurantFee,mode:'order' as const,cents:60}};
  const settled=calculateDrop(t,pair);
  const stored=JSON.parse(JSON.stringify(settled.snapshot));
  const after=restateDrop(t,[pair[0],{...pair[1],outcome:'restaurantRefund'}],stored);
  assert.equal(settled.charged,120);
  assert.equal(after.charged,60);
  assert.equal(after.restaurant,440); // b's original commission allocation was zero
  stored.allocations[0].commission=0;
  assert.equal(after.snapshot.allocations[0].commission,1);
  assert.throws(()=>restateDrop(t,pair,stored),RangeError);
  assert.throws(()=>Object.defineProperty(after.snapshot.allocations[0],'food',{value:50}),TypeError);
  const one=pair.slice(0,1);
  const paid=calculateDrop(terms,one);
  const reversed=restateDrop(terms,[{...one[0],outcome:'restaurantRefund'}],paid.snapshot);
  assert.equal(reversed.charged,2500);
  assert.equal(reversed.transfer,0);
  assert.equal(reversed.owed,2500);
  assert.equal(restateDrop(terms,[{...one[0],outcome:'restaurantRefund'}],paid.snapshot,{wholeDropCancelled:true}).charged,0);
});

test('[#430 RD-03] debt priority, nonwaivable costs and exact integer bounds', () => {
  const debts=[{id:'new',incurredAt:2,cents:2000},{id:'old',incurredAt:1,cents:1000}];
  const sale: Order={id:'s',units:1,outcome:'pickedUp'};
  const r=calculateDrop(terms,[sale],{olderDebts:debts,costDeduction:100});
  assert.equal(r.charged,2500);
  assert.deepEqual(r.remainingDebts,[{id:'new',incurredAt:2,cents:1675}]);
  assert.equal(r.costDebt,100);
  assert.equal(r.owed,1775);
  assert.equal(r.transfer,0);
  const refund=calculateDrop(terms,[{...sale,outcome:'restaurantRefund',restaurantPaysStripe:true,reverseTax:false}],{costDeduction:100});
  assert.equal(refund.charged,0);
  assert.equal(refund.owed,171+371+100);
  assert.equal(refund.transfer,0);
  for (const invalid of [{outcome:'typo'},{restaurantPaysStripe:1},{reverseTax:'yes'},{influencer:{fixed:1,percent:1}},{influencer:{other:1}}])
    assert.throws(()=>calculateDrop(single,[{...sale,...invalid} as Order]),RangeError);
  for (const invalid of [{mode:'other'},{shortfall:'other'}])
    assert.throws(()=>calculateDrop({...terms,restaurantFee:{...terms.restaurantFee,...invalid} as Terms['restaurantFee']},[sale]),RangeError);
  assert.throws(()=>calculateDrop(single,[sale],{olderDebts:[{id:'a',incurredAt:0,cents:Number.MAX_SAFE_INTEGER},{id:'b',incurredAt:0,cents:9999}]}),RangeError);
});

test('[#430 RD-01] founder fee decisions and payout receipts', () => {
  const pickup: Order = {id:'p',units:1,outcome:'pickedUp',restaurantPaysStripe:true};
  check('pickup, restaurant fee-payer flag on', calculateDrop(single,[pickup]), [4871,0,3825,0,171,0,371,504]);
  check('dispute, $1.50 influencer configured', calculateDrop(single,[{...pickup,outcome:'lostDispute',influencer:{fixed:150},disputeFee:1500}]),
    [4871,4871,3825,0,171,1500,0,-5496]);
  const outcomes: Order['outcome'][] = ['pickedUp','noShow','goodwill','helloDropError','lostDispute','restaurantRefund','latePayment'];
  const mixed = outcomes.map((outcome,i)=>({...pickup,id:String(i),outcome,disputeFee:1500}));
  const fees:Terms = {...terms,restaurantFee:{mode:'order',cents:100,shortfall:'carry'}};
  assert.equal(calculateDrop(fees,mixed).charged,500);
  const refund=calculateDrop(single,[{...pickup,outcome:'restaurantRefund'}]);
  assert.equal(refund.owed,171);
  assert.equal(refund.transfer,0);
  const next=calculateDrop(single,[pickup],{olderDebts:[{id:'previous-refund',incurredAt:1,cents:refund.owed}]});
  assert.equal(next.transfer,3654);
  assert.equal(next.owed,0);
});

test('[#430 RD-03] won dispute, separate provider charges and late settlement receipts', () => {
  const order: Order = {id:'one', units:1, outcome:'pickedUp', disputeFee:1500};
  const settled = calculateDrop(single,[order]);
  check('won dispute',settled,[4871,0,3825,0,171,1500,371,-996]);
  assert.equal(providerDifference(settled,{...settled,dispute:1499}).balanced,false);
  const late: Order = {id:'late',units:1,outcome:'latePayment'};
  const amended = restateDrop(single,[order,late],settled.snapshot);
  assert.throws(() => restateDrop(single,[{...order,outcome:'latePayment'}],settled.snapshot),
    /settled sale cannot become a late payment/);
  check('new late payment',amended,[9742,4871,3825,0,342,1500,371,-1167]);
  assert.deepEqual(amended.snapshot.allocations,settled.snapshot.allocations);
  assert.throws(()=>restateDrop(single,[late],settled.snapshot));
  assert.throws(()=>restateDrop(single,[order],amended.snapshot));
  assert.throws(()=>restateDrop(single,[order,{...late,outcome:'pickedUp'}],settled.snapshot));
  const payer: Terms = {...single,restaurantRefundDisputePayer:'restaurant'};
  const refund = calculateDrop(payer,[{...order,outcome:'restaurantRefund',additionalDisputeFees:[200]}]);
  check('restaurant pays both dispute charges',refund,[4871,4871,-1700,0,171,1700,0,-171]);
  assert.equal(refund.owed,1700);
});

test('[#430 RD-02] restatements retain the waiver and frozen Drop terms', () => {
  const sale: Order={id:'one',units:1,outcome:'pickedUp'};
  const refund: Order={...sale,outcome:'restaurantRefund'};
  for(const shortfall of ['waive','carry'] as const) {
    const rules:Terms={...single,restaurantFee:{mode:'drop',cents:500,shortfall}};
    const initial=calculateDrop(rules,[sale]);
    assert.equal(restateDrop(rules,[refund],initial.snapshot).charged,500);
    assert.equal(calculateDrop(rules,[refund]).charged,shortfall==='carry'?500:0);
    const cancelled=restateDrop(rules,[refund],initial.snapshot,{wholeDropCancelled:true});
    assert.equal(restateDrop(rules,[refund],cancelled.snapshot).charged,0);
    assert.throws(()=>restateDrop({...rules,stripeFlat:999},[sale],initial.snapshot),/terms mismatch/);
  }
});
test('[#430 RD-03] revisiting a payout uses its opening debt and cumulative cash',()=>{
  const order:Order={id:'one',units:1,outcome:'pickedUp'};
  const olderDebts=[{id:'prior',incurredAt:1,cents:4000}];
  const first=calculateDrop(single,[order],{olderDebts});
  assert.equal(first.owed,175);
  const credit=restateDrop(single,[order],first.snapshot,{olderDebts,restaurantCredit:500});
  assert.equal(credit.transfer,325);
  const paid=restateDrop(single,[order],credit.snapshot,{olderDebts,restaurantCredit:500,previouslyTransferred:325});
  assert.equal(paid.owed,0);
  assert.equal(paid.transfer,0);
});

test('[#430 RD-03] restaurant refunds and late payments retain their original Stripe fee classification', () => {
  const refund: Order = {id:'one', units:1, outcome:'restaurantRefund', restaurantPaysStripe:true};
  const late: Order = {...refund, outcome:'latePayment'};
  for (const [original, changed] of [[refund, late], [late, refund]]) {
    const settled = calculateDrop(single, [original]);
    assert.throws(() => restateDrop(single, [changed], settled.snapshot), /late payment classification/);
  }
  const empty = calculateDrop(single, []);
  const appended = restateDrop(single, [late], empty.snapshot);
  assert.throws(() => restateDrop(single, [refund], appended.snapshot), /late payment classification/);
});

test('[#430 RD-03] protect tax from older debt and keep picked-up food payable on cancellation', () => {
  const picked: Order = {id:'one',units:1,outcome:'pickedUp'};
  const cash = calculateDrop(single,[picked],{remitter:'restaurant',olderDebts:[{id:'old',incurredAt:1,cents:5000}]});
  assert.deepEqual([cash.transfer,cash.taxTransfer,cash.owed],[0,371,1175]);
  const before = calculateDrop(terms,[picked,{...picked,id:'two'}]);
  const after = restateDrop(terms,[picked,{...picked,id:'two',outcome:'restaurantRefund'}],before.snapshot,{wholeDropCancelled:true});
  assert.deepEqual([after.restaurant,after.charged,after.refunds,after.difference],[3825,0,4871,0]);
  for (const patch of [{unexpected:'field'},{feesWaivedAfterSettlement:false},{allocations:[{...cash.snapshot.allocations[0],unexpected:1}]}])
    assert.throws(()=>restateDrop(single,[picked],{...cash.snapshot,...patch} as typeof cash.snapshot),/invalid stored settlement fields/);
  const late: Order = {...picked,id:'late',outcome:'latePayment'};
  assert.throws(()=>restateDrop(single,[picked,late],{...cash.snapshot,allocations:[...cash.snapshot.allocations,{id:'late',food:4500,commission:675}]}),/invalid stored commission allocation/);
});

test('[#430 RD-03] R-13 R-23 separate tax transfers, remitter identity and historical inputs',()=>{
  const order:Order={id:'sale',units:1,outcome:'pickedUp'};
  const original=calculateDrop(single,[order],{remitter:'restaurant'});
  const stored=JSON.parse(JSON.stringify(original.snapshot));
  for(const amount of [-1,1.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1])
    assert.throws(()=>restateDrop(single,[order],stored,{previouslyTransferred:0,previouslyTransferredTax:amount}),/previously transferred tax/);
  assert.throws(()=>restateDrop(single,[order],stored),/split prior food and tax/);
  assert.throws(()=>restateDrop(single,[order],stored,{previouslyTransferredTax:371}),/split prior food and tax/);
  assert.throws(()=>restateDrop(single,[order],stored,{previouslyTransferred:0}),/split prior food and tax/);
  assert.throws(()=>restateDrop(single,[order],stored,{previouslyTransferredTax:0}),/split prior food and tax/);
  const unsent=restateDrop(single,[order],stored,{previouslyTransferred:0,previouslyTransferredTax:0});
  assert.deepEqual([unsent.transfer,unsent.taxTransfer,unsent.difference],[3825,371,0]);
  assert.throws(()=>restateDrop(single,[order],stored,{previouslyTransferred:4196}),/split prior food and tax/);
  assert.throws(()=>restateDrop(single,[order],stored,{remitter:'helloDrop'}),/remitter mismatch/);
  assert.throws(()=>calculateDrop(single,[order],{remitter:'helloDrop',previouslyTransferredTax:1}),/unexpected restaurant tax/);
  assert.throws(()=>restateDrop(single,[order],{...stored,remitter:undefined}),/stored tax remitter required/);
  assert.throws(()=>restateDrop(single,[order],{...stored,orderIds:[3]}),/invalid ID/);
  assert.throws(()=>restateDrop(single,[order],{...stored,flatFee:-1}),/invalid stored flat fee/);
  assert.throws(()=>restateDrop(single,[order],{...stored,perOrderFees:[{id:'sale',cents:'0'}]}),/invalid stored order fee/);
  assert.throws(()=>restateDrop(single,[order],{...stored,cancelled:'false'}),/invalid settlement state/);
  const partial=restateDrop(single,[order],stored,{previouslyTransferred:3825,previouslyTransferredTax:100});
  assert.deepEqual([partial.transfer,partial.taxTransfer,partial.owed],[0,271,0]);
  const excess=restateDrop(single,[order],stored,{previouslyTransferred:3800,previouslyTransferredTax:500});
  assert.deepEqual([excess.transfer,excess.taxTransfer,excess.owed],[0,0,104]);
});

test('[#430 RD-02] C-30 R-14 cancellation preserves handover and permanently waives the original fee',()=>{
  const a:Order={id:'picked',units:1,outcome:'pickedUp'};
  const b:Order={id:'second',units:1,outcome:'noShow'};
  const before=calculateDrop(terms,[a,b],{remitter:'restaurant'});
  assert.deepEqual([before.transfer,before.taxTransfer,before.snapshot.flatFee],[5150,742,2500]);
  const orders:Order[]=[a,{...b,outcome:'restaurantRefund'}];
  const paid={previouslyTransferred:5150,previouslyTransferredTax:742};
  const after=restateDrop(terms,orders,before.snapshot,{...paid,wholeDropCancelled:true});
  // Food overpayment 5150 - 3825, plus 371 tax reversed exactly once.
  assert.deepEqual([after.charged,after.transfer,after.taxTransfer,after.owed,after.difference],[0,0,0,1696,0]);
  assert.equal(after.snapshot.feesWaivedAfterSettlement,true);
  assert.equal(after.snapshot.flatFee,2500);
  assert.deepEqual(restateDrop(terms,orders,JSON.parse(JSON.stringify(after.snapshot)),paid),after);
});
