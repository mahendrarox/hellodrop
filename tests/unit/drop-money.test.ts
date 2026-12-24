import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateDrop, allocateCommission, commissionReversal, quote, restaurantTransfer, providerDifference } from '../../lib/money/calculator.ts';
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
  const paid = calculateDrop(single,[base]);
  const reversed = calculateDrop(single,[{...base,outcome:'restaurantRefund'}],{allocations:paid.allocations});
  assert.equal(restaurantTransfer(paid,'restaurant') - restaurantTransfer(reversed,'restaurant'), 4196);
  check('restaurant remitter refund', reversed, [4871,4871,0,0,171,0,0,-171]);
  check('honored dispute', calculateDrop(single,[{...base,outcome:'lostDispute',disputeFee:1500}],{allocations:paid.allocations}),[4871,4871,3825,0,171,1500,0,-5496]);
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
    assert.equal(calculateDrop(single,refund,{allocations:paid.allocations}).restaurant,paid.restaurant);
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
    assert.equal(result.carry,shortfall === 'carry' ? 175 : 0);
    assert.equal(result.stripe,190);
    assert.equal(result.restaurant,0);
  }
  let seed = 430;
  function next(max: number) { seed = (Math.imul(seed,1664525)+1013904223) >>> 0; return Math.floor(seed / 4294967296 * max); }
  const outcomes: Order['outcome'][] = ['pickedUp','noShow','restaurantRefund','latePayment','goodwill','helloDropError','lostDispute'];
  for (let i=0;i<10000;i++) {
    const mixed = orders.slice(0,1+next(15)).map(o=>({...o,units:1+next(4),outcome:outcomes[next(7)],reverseTax:next(2)===1,disputeFee:1500}));
    const result = calculateDrop({...terms,price:(5+next(196))*100,tax:{mode:next(2)?'added':'included',rate:next(1501)},commissionRate:next(3001)},mixed);
    assert.equal(result.difference,0);
  }
});
