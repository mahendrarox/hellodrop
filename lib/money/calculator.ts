// All amounts are integer cents. Percentages use basis points (100 = 1%).
export type Tax = { rate: number; mode: 'added' | 'included' };
export type Pay = { fixed: number } | { percent: number };
export type Outcome = 'pickedUp' | 'noShow' | 'restaurantRefund' | 'latePayment' | 'goodwill' | 'helloDropError' | 'lostDispute';
export type Order = {
  id: string; units: number; outcome: Outcome;
  influencer?: Pay; honored?: boolean; actualStripeFee?: number; disputeFee?: number;
  reverseTax?: boolean; restaurantPaysStripe?: boolean;
};
export type Terms = {
  price: number; tax: Tax; commissionRate: number;
  stripeRate: number; stripeFlat: number;
  restaurantFee: { mode: 'none' | 'drop' | 'order'; cents: number; shortfall: 'waive' | 'carry' };
};
export type Allocation = { id: string; food: number; commission: number };

function integer(value: number, name: string, max = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value) || value < 0 || value > max) throw new RangeError(name);
  return value;
}
function rate(value: number) { return integer(value, 'basis points', 10000); }
function amount(n: bigint) {
  const value = Number(n);
  if (!Number.isSafeInteger(value)) throw new RangeError('amount exceeds exact integer range');
  return value;
}
function rounded(base: number, numerator: number, denominator = 10000) {
  const product = BigInt(integer(base, 'base')) * BigInt(numerator);
  return amount((2n * product + BigInt(denominator)) / (2n * BigInt(denominator)));
}

export function quote(price: number, units: number, tax: Tax) {
  if (!Number.isInteger(price) || price % 100 || price < 500 || price > 20000) throw new RangeError('whole-dollar price $5–$200');
  if (!Number.isInteger(units) || units < 1 || units > 4) throw new RangeError('units 1–4');
  const subtotal = price * units;
  const bps = rate(tax.rate);
  if (tax.mode !== 'included' && tax.mode !== 'added') throw new RangeError('tax mode');
  const included = tax.mode === 'included';
  const taxCents = rounded(subtotal, bps, included ? 10000 + bps : 10000);
  const food = included ? subtotal - taxCents : subtotal;
  return { food, tax: taxCents, total: food + taxCents };
}

// Call once on eligible orders at settlement. Store the returned immutable rows.
export function allocateCommission(orders: ReadonlyArray<{ id: string; food: number }>, bps: number): Allocation[] {
  rate(bps);
  const ids = new Set<string>();
  const rows = orders.map(({ id, food }) => {
    if (!id || ids.has(id)) throw new RangeError('missing or duplicate order ID');
    ids.add(id);
    const product = BigInt(integer(food, 'food')) * BigInt(bps);
    return { id, food, commission: amount(product / 10000n), remainder: Number(product % 10000n) };
  });
  const target = rounded(rows.reduce((sum, r) => sum + r.food, 0), bps);
  const extra = target - rows.reduce((sum, r) => sum + r.commission, 0);
  rows.sort((a, b) => b.remainder - a.remainder || (a.id < b.id ? -1 : 1));
  return rows.map(({ id, food, commission }, i) => ({ id, food, commission: commission + Number(i < extra) }));
}

export function commissionReversal(row: Allocation, outcome: Outcome) {
  return outcome === 'restaurantRefund' && row.commission > 0 ? -row.commission : 0;
}

// A pure calculation on a single run. After settlement always supply its original
// allocations; later refunds cannot move a rounding cent to a different order.
export function calculateDrop(terms: Terms, orders: readonly Order[], options: {
  allocations?: readonly Allocation[]; wholeDropCancelled?: boolean;
  restaurantCredit?: number; costDeduction?: number;
} = {}) {
  const rows = orders.map(o => {
    const q = quote(terms.price, o.units, terms.tax);
    const entitled = o.outcome !== 'restaurantRefund' && o.outcome !== 'latePayment';
    const refunded = o.outcome !== 'pickedUp' && o.outcome !== 'noShow';
    return { o, q, entitled, refunded };
  });
  if (new Set(orders.map(o => o.id)).size !== orders.length || orders.some(o => !o.id)) throw new RangeError('order ID');
  const allocations = options.allocations ?? allocateCommission(rows.filter(r => r.entitled).map(r => ({ id: r.o.id, food: r.q.food })), terms.commissionRate);
  const byId = new Map(allocations.map(r => [r.id, r]));
  if (byId.size !== allocations.length) throw new RangeError('duplicate allocation');
  const credit = integer(options.restaurantCredit ?? 0, 'credit');
  const deduction = integer(options.costDeduction ?? 0, 'deduction');
  let payments = 0, refunds = 0, restaurant = 0, influencer = 0, stripe = 0, dispute = 0, tax = 0;
  let commission = 0, platformStripe = 0, platformRefundCost = 0, eligibleOrders = 0;
  for (const { o, q, entitled, refunded } of rows) {
    const row = byId.get(o.id);
    if ((entitled && !row) || (row && row.food !== q.food)) throw new Error('allocation mismatch');
    const share = entitled && row ? integer(row.commission, 'commission', q.food) : 0;
    const fee = o.actualStripeFee === undefined
      ? rounded(q.total, rate(terms.stripeRate)) + integer(terms.stripeFlat, 'flat fee')
      : integer(o.actualStripeFee, 'actual processing fee');
    const merchantFee = o.restaurantPaysStripe && (o.outcome === 'restaurantRefund' || !refunded) ? fee : 0;
    payments += q.total;
    refunds += refunded ? q.total : 0;
    stripe += fee;
    platformStripe += fee - merchantFee;
    commission += share;
    restaurant += (entitled ? q.food - share : 0) - merchantFee;
    eligibleOrders += Number(entitled);
    if (entitled && refunded) platformRefundCost += q.food;
    if (!refunded || o.reverseTax === false) tax += q.tax;
    if (refunded && o.reverseTax === false) {
      if (o.outcome === 'restaurantRefund') restaurant -= q.tax;
      else platformRefundCost += q.tax;
    }
    if (o.outcome === 'lostDispute') dispute += integer(o.disputeFee ?? 0, 'dispute fee');
    if (o.influencer && (o.outcome === 'pickedUp' || (entitled && refunded && (o.honored || o.outcome === 'lostDispute')))) influencer += 'fixed' in o.influencer
      ? integer(o.influencer.fixed, 'influencer fee') : rounded(q.food, rate(o.influencer.percent));
  }
  const rule = terms.restaurantFee;
  const requested = options.wholeDropCancelled || rule.mode === 'none' ? 0 :
    integer(rule.cents, 'restaurant fee') * (rule.mode === 'order' ? eligibleOrders : 1);
  const charged = Math.min(requested, Math.max(0, restaurant));
  const carry = rule.shortfall === 'carry' ? requested - charged : 0;
  restaurant += credit - deduction - charged;
  const helloDrop = commission + charged - influencer - platformStripe - dispute - platformRefundCost - credit + deduction;
  const difference = payments - refunds - restaurant - influencer - stripe - dispute - tax - helloDrop;
  const totals = { payments, refunds, restaurant, influencer, stripe, dispute, tax, helloDrop, difference };
  if (Object.values(totals).some(v => !Number.isSafeInteger(v))) throw new RangeError('unsafe total');
  return { ...totals, allocations, charged, carry };
}

// Remitted tax travels with the restaurant transfer but remains separate in reports.
export function restaurantTransfer(result: { restaurant: number; tax: number }, remitter: 'restaurant' | 'helloDrop') {
  return result.restaurant + (remitter === 'restaurant' ? result.tax : 0);
}

export function providerDifference(result: { payments: number; refunds: number; stripe: number },
  observed: { payments: number; refunds: number; stripe: number }) {
  // Check components individually so opposing variances cannot mask each other.
  const deltas = { payments: observed.payments - result.payments, refunds: observed.refunds - result.refunds,
    stripe: observed.stripe - result.stripe };
  return { deltas, balanced: Object.values(deltas).every(v => v === 0) };
}
