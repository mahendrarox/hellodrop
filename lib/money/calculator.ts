import {validPriceCents,maxPriceDollars} from "../drops/limits";
// All amounts are integer cents. Percentages use basis points (100 = 1%).
export type Tax = { rate: number; mode: 'added' | 'included' };
export type Pay = { fixed: number } | { percent: number };
export type Outcome = 'pickedUp' | 'noShow' | 'restaurantRefund' | 'latePayment' | 'goodwill' | 'helloDropError' | 'lostDispute';
export type Order = {
  id: string; units: number; outcome: Outcome;
  influencer?: Pay; actualStripeFee?: number; disputeFee?: number; additionalDisputeFees?: readonly number[];
  reverseTax?: boolean; restaurantPaysStripe?: boolean;
};
export type Terms = {
  restaurantRefundDisputePayer?: 'helloDrop' | 'restaurant';
  price: number; tax: Tax; commissionRate: number;
  stripeRate: number; stripeFlat: number;
  restaurantFee: { mode: 'none' | 'drop' | 'order'; cents: number; shortfall: 'waive' | 'carry' };
};
export type Allocation = Readonly<{ id: string; food: number; commission: number }>;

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
  if (!validPriceCents(price)) throw new RangeError('whole-dollar price $5–);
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
export function allocateCommission(orders: ReadonlyArray<{ id: string; food: number }>, bps: number): readonly Allocation[] {
  rate(bps);
  const ids = new Set<string>();
  const rows = orders.map(({ id, food }) => {
    if (typeof id !== 'string' || !id.trim() || ids.has(id)) throw new RangeError('missing or duplicate order ID');
    ids.add(id);
    const product = BigInt(integer(food, 'food')) * BigInt(bps);
    return { id, food, commission: amount(product / 10000n), remainder: Number(product % 10000n) };
  });
  const totalFood = rows.reduce((sum, r) => sum + BigInt(r.food), 0n);
  const target = (totalFood * BigInt(bps) + 5000n) / 10000n;
  const extra = amount(target - rows.reduce((sum, r) => sum + BigInt(r.commission), 0n));
  rows.sort((a, b) => b.remainder - a.remainder || (a.id < b.id ? -1 : 1));
  return Object.freeze(rows.map(({ id, food, commission }, i) => Object.freeze({ id, food, commission: commission + Number(i < extra) })));
}

export function commissionReversal(row: Allocation, outcome: Outcome) {
  return outcome === 'restaurantRefund' && row.commission > 0 ? -row.commission : 0;
}

const outcomes: readonly Outcome[] = ['pickedUp', 'noShow', 'goodwill', 'helloDropError', 'lostDispute', 'restaurantRefund', 'latePayment'];

function choice<T extends string>(value: T, valid: readonly T[], field: string) {
  if (!valid.includes(value)) throw new RangeError(field);
}
function optionalFlag(value: unknown, field: string) {
  if (value !== undefined && typeof value !== 'boolean') throw new RangeError(field);
}
function id(value: string) {
  if (typeof value !== 'string' || !value.trim()) throw new RangeError('invalid ID');
}
function validate(terms: Terms, orders: readonly Order[]) {
  quote(terms.price, 1, terms.tax);
  choice(terms.restaurantRefundDisputePayer ?? 'helloDrop', ['helloDrop', 'restaurant'], 'dispute payer');
  rate(terms.commissionRate);
  rate(terms.stripeRate);
  integer(terms.stripeFlat, 'fixed processing fee');
  choice(terms.restaurantFee.mode, ['none', 'drop', 'order'], 'restaurant fee mode');
  choice(terms.restaurantFee.shortfall, ['waive', 'carry'], 'fee shortfall');
  integer(terms.restaurantFee.cents, 'restaurant fee');
  const ids = new Set<string>();
  for (const order of orders) {
    id(order.id);
    if (ids.has(order.id)) throw new RangeError('duplicate order');
    ids.add(order.id);
    choice(order.outcome, outcomes, 'order outcome');
    optionalFlag(order.reverseTax, 'reverseTax');
    optionalFlag(order.restaurantPaysStripe, 'restaurantPaysStripe');
    if (order.actualStripeFee !== undefined) integer(order.actualStripeFee, 'actual processing fee');
    if (order.disputeFee !== undefined || order.outcome === 'lostDispute') integer(order.disputeFee!, 'dispute fee');
    if (order.additionalDisputeFees !== undefined) {
      if (!Array.isArray(order.additionalDisputeFees) || order.disputeFee === undefined) throw new RangeError('additional dispute fees');
      for (const charge of order.additionalDisputeFees) integer(charge, 'additional dispute fee');
    }
    const pay = order.influencer;
    if (pay !== undefined) {
      if (!pay || typeof pay !== 'object' || Object.keys(pay).length !== 1) throw new RangeError('influencer terms');
      if ('fixed' in pay) integer(pay.fixed, 'fixed influencer pay');
      else if ('percent' in pay) rate(pay.percent);
      else throw new RangeError('influencer terms');
    }
  }
}

export type Debt = Readonly<{ id: string; incurredAt: number; cents: number }>;
// For a restatement, olderDebts is the opening debt list for this Drop and
// previouslyTransferred is cumulative food cash. previouslyTransferredTax tracks tax cash separately.
// remainingDebts is a replacement balance, never an additional collection.
// This draft calculator has no deployed ledger. Never import a combined historical
// payout as food: split it from the provider ledger first, even when tax sent was 0.
// A stored snapshot is the calculator payload only. Keep DB metadata outside it.
type Options = {
  wholeDropCancelled?: boolean; restaurantCredit?: number; costDeduction?: number;
  olderDebts?: readonly Debt[]; previouslyTransferred?: number; previouslyTransferredTax?: number; remitter?: 'restaurant' | 'helloDrop';
};
type FeeRow = Readonly<{id: string; cents: number}>;
export type Settlement = Readonly<{
  remitter: 'restaurant' | 'helloDrop';
  allocations: readonly Allocation[]; orderIds: readonly string[];
  latePaymentIds?: readonly string[];
  perOrderFees: readonly FeeRow[]; flatFee: number; termsKey: string; cancelled: boolean; feesWaivedAfterSettlement?: true;
}>;

function termsKey(t: Terms) {
  return JSON.stringify([t.price,t.tax.mode,t.tax.rate,t.commissionRate,t.stripeRate,t.stripeFlat,
    t.restaurantFee.mode,t.restaurantFee.cents,t.restaurantFee.shortfall,
    ...(t.restaurantRefundDisputePayer === 'restaurant' ? ['restaurant'] : [])]);
}

function allocateFees(terms: Terms, allocations: readonly Allocation[], cancelled: boolean) {
  const rule = terms.restaurantFee;
  let available = allocations.reduce((sum, r) => sum + BigInt(r.food - r.commission), 0n);
  function assess() {
    const nominal = BigInt(rule.cents);
    const fee = rule.shortfall === 'carry' || available >= nominal ? nominal : available;
    available = available > fee ? available - fee : 0n;
    return amount(fee);
  }
  // Stable order also fixes which order owns a partially waived fee.
  const ids = allocations.map(r => r.id).sort();
  const perOrderFees = !cancelled && rule.mode === 'order' ? ids.map(id => ({id, cents: assess()})) : [];
  const flatFee = !cancelled && rule.mode === 'drop' ? assess() : 0;
  return {flatFee, perOrderFees};
}
function freezeSnapshot(snapshot: Settlement): Settlement {
  return Object.freeze({
    ...snapshot, orderIds: Object.freeze([...snapshot.orderIds]),
    latePaymentIds: Object.freeze([...(snapshot.latePaymentIds ?? [])]),
    allocations: Object.freeze(snapshot.allocations.map(r => Object.freeze({...r}))),
    perOrderFees: Object.freeze(snapshot.perOrderFees.map(r => Object.freeze({...r})))
  });
}
function retainsFood(outcome: Outcome) { return outcome !== 'restaurantRefund' && outcome !== 'latePayment'; }

function validateSnapshot(t: Terms, orders: readonly Order[], s: Settlement) {
  if (!s || s.termsKey !== termsKey(t)) throw new RangeError('settlement terms mismatch');
  choice(s.remitter,['restaurant','helloDrop'],'stored tax remitter required');
  const fields = ['remitter','allocations','orderIds','latePaymentIds','perOrderFees','flatFee','termsKey','cancelled','feesWaivedAfterSettlement'];
  if (Object.keys(s).some(key => !fields.includes(key)) ||
      ('feesWaivedAfterSettlement' in s && s.feesWaivedAfterSettlement !== true) ||
      !Array.isArray(s.orderIds) || !Array.isArray(s.allocations) || !Array.isArray(s.perOrderFees) ||
      ('latePaymentIds' in s && !Array.isArray(s.latePaymentIds)) ||
      s.allocations.some(row => !row || Object.keys(row).some(key => !['id','food','commission'].includes(key))) ||
      s.perOrderFees.some(row => !row || Object.keys(row).some(key => !['id','cents'].includes(key)))) {
    throw new RangeError('invalid stored settlement fields');
  }
  integer(s.flatFee,'invalid stored flat fee');
  for (const key of [...s.orderIds,...(s.latePaymentIds ?? [])]) id(key);
  for (const row of s.perOrderFees) {
    id(row.id);
    integer(row.cents,'invalid stored order fee');
  }
  const all = new Map(orders.map(o => [o.id,o]));
  const originalIds = new Set(s.orderIds);
  if (originalIds.size !== s.orderIds.length ||
    orders.some(o => !originalIds.has(o.id) && o.outcome !== 'latePayment') ||
    s.orderIds.some(key => !all.has(key))) throw new RangeError('settled order set changed');
  const allocatedIds = new Set(s.allocations.map(row => row.id));
  // Older snapshots identify sales but cannot distinguish late receipts from restaurant refunds.
  if (!s.latePaymentIds && s.orderIds.some(key => !allocatedIds.has(key))) {
    throw new RangeError('original late payment classification required');
  }
  const lateIds = new Set(s.latePaymentIds ?? []);
  if (lateIds.size !== (s.latePaymentIds?.length ?? 0) ||
      [...lateIds].some(key => !originalIds.has(key) || allocatedIds.has(key))) {
    throw new RangeError('invalid stored late payment classification');
  }
  for (const order of orders) {
    if (originalIds.has(order.id) && (order.outcome === 'latePayment') !== lateIds.has(order.id)) {
      throw new RangeError('settled sale cannot become a late payment or change its original late payment classification');
    }
  }
  // Validate original shares against original food only. Never apportion using updated outcomes.
  const expected = new Map(allocateCommission(s.allocations, t.commissionRate).map(r => [r.id,r.commission]));
  for (const r of s.allocations) {
    const o = all.get(r.id);
    if (!originalIds.has(r.id) || !o || r.food !== quote(t.price,o.units,t.tax).food || expected.get(r.id) !== r.commission)
      throw new RangeError('invalid stored commission allocation');
  }
  if (orders.some(o => retainsFood(o.outcome) && !expected.has(o.id))) throw new RangeError('missing original allocation');
  if (typeof s.cancelled !== 'boolean') throw new RangeError('invalid settlement state');
  const normal = allocateFees(t,s.allocations,s.cancelled);
  if (s.flatFee !== normal.flatFee || s.perOrderFees.length !== normal.perOrderFees.length ||
    normal.perOrderFees.some((row,i) => row.id !== s.perOrderFees[i].id || row.cents !== s.perOrderFees[i].cents))
    throw new RangeError('invalid original fee allocation');
}

function payout(available: bigint, currentFee: bigint, currentCosts: bigint, debts: readonly Debt[]) {
  const ids = new Set<string>();
  for (const d of debts) {
    id(d.id);
    if (ids.has(d.id)) throw new RangeError('duplicate debt');
    ids.add(d.id);
    integer(d.incurredAt,'debt date');
    integer(d.cents,'debt amount');
  }
  let cash = available > 0n ? available : 0n;
  function collect(due: bigint) {
    const paid = cash < due ? cash : due;
    cash -= paid;
    return due - paid;
  }
  const feeDebt = collect(currentFee);
  const older = [...debts].sort((a,b) => a.incurredAt - b.incurredAt || (a.id < b.id ? -1 : 1));
  const remainingDebts = older.map(d => ({...d,cents:amount(collect(BigInt(d.cents)))})).filter(d => d.cents > 0);
  const costDebt = collect(currentCosts + (available < 0n ? -available : 0n));
  const owed = remainingDebts.reduce((sum,d) => sum + BigInt(d.cents),feeDebt + costDebt);
  return {transfer:amount(cash), owed:amount(owed), feeDebt:amount(feeDebt), costDebt:amount(costDebt), remainingDebts};
}

// Preview / first settlement. Persist the returned snapshot for future restatements.
export function calculateDrop(t: Terms, orders: readonly Order[], options: Options = {}) {
  validate(t,orders);
  const eligible = orders.filter(o => retainsFood(o.outcome)).map(o => ({id:o.id,food:quote(t.price,o.units,t.tax).food}));
  const allocations = allocateCommission(eligible,t.commissionRate);
  const cancelled = options.wholeDropCancelled ?? false;
  const fees = allocateFees(t,allocations,cancelled);
  const snapshot = freezeSnapshot({remitter:options.remitter ?? 'helloDrop',termsKey:termsKey(t),orderIds:orders.map(o=>o.id),latePaymentIds:orders.filter(o=>o.outcome==='latePayment').map(o=>o.id),allocations,cancelled,...fees});
  return summarize(t,orders,options,snapshot);
}

// Post-settlement entry point requires the original snapshot, including fees.
export function restateDrop(t: Terms, orders: readonly Order[], original: Settlement, options: Options = {}) {
  validate(t,orders);
  validateSnapshot(t,orders,original);
  const waiver = options.wholeDropCancelled ? {feesWaivedAfterSettlement: true as const} : {};
  const snapshot = freezeSnapshot({...original, ...waiver, orderIds: orders.map(order => order.id),
    latePaymentIds: orders.filter(order => order.outcome === 'latePayment').map(order => order.id)});
  return summarize(t,orders,options,snapshot,true);
}
function summarize(t: Terms, orders: readonly Order[], options: Options, snapshot: Settlement, restatement = false) {
  optionalFlag(options.wholeDropCancelled,'whole Drop cancellation');
  const remitter = snapshot.remitter;
  if (options.remitter !== undefined && options.remitter !== remitter)
    throw new RangeError('settlement tax remitter mismatch');
  // A missing ledger value is unknown, not proof that no cash was sent.
  const foodSent = options.previouslyTransferred, taxSent = options.previouslyTransferredTax;
  if (remitter === 'restaurant' && (restatement || foodSent !== undefined || taxSent !== undefined) &&
      (foodSent === undefined || taxSent === undefined))
    throw new RangeError('split prior food and tax transfers required');
  choice(remitter,['restaurant','helloDrop'],'tax remitter');
  const credit = BigInt(integer(options.restaurantCredit ?? 0,'credit'));
  const deduction = BigInt(integer(options.costDeduction ?? 0,'deduction'));
  const transferred = BigInt(integer(foodSent === undefined ? 0 : foodSent,'previously transferred'));
  const shares = new Map(snapshot.allocations.map(r => [r.id,BigInt(r.commission)]));
  const fees = new Map(snapshot.perOrderFees.map(r => [r.id,BigInt(r.cents)]));
  let payments=0n, refunds=0n, foodPay=0n, influencer=0n, stripe=0n, dispute=0n, tax=0n;
  let commission=0n, merchantCosts=deduction, merchantStripe=0n, merchantDispute=0n, platformRefund=0n, assessed=BigInt(snapshot.flatFee);
  for (const o of orders) {
    const q=quote(t.price,o.units,t.tax);
    const fee=o.actualStripeFee === undefined ? BigInt(rounded(q.total,t.stripeRate)) + BigInt(t.stripeFlat) : BigInt(o.actualStripeFee);
    payments += BigInt(q.total);
    stripe += fee;
    if (retainsFood(o.outcome)) {
      const share=shares.get(o.id)!;
      commission += share;
      foodPay += BigInt(q.food)-share;
      assessed += fees.get(o.id) ?? 0n;
    }
    if (o.outcome === 'pickedUp' || o.outcome === 'noShow') tax += BigInt(q.tax);
    else {
      refunds += BigInt(q.total);
      if (retainsFood(o.outcome)) platformRefund += BigInt(q.food);
      if (o.reverseTax === false) {
        tax += BigInt(q.tax);
        if (o.outcome === 'restaurantRefund') merchantCosts += BigInt(q.tax);
        else platformRefund += BigInt(q.tax);
      }
    }
    if (o.restaurantPaysStripe && o.outcome === 'restaurantRefund') { merchantCosts += fee; merchantStripe += fee; }
    const disputeCharges = (o.additionalDisputeFees ?? []).reduce((sum, charge) => sum + BigInt(charge), BigInt(o.disputeFee ?? 0));
    dispute += disputeCharges;
    if (o.outcome === 'restaurantRefund' && t.restaurantRefundDisputePayer === 'restaurant') {
      merchantCosts += disputeCharges;
      merchantDispute += disputeCharges;
    }
    if (o.outcome === 'pickedUp' && o.influencer)
      influencer += BigInt('fixed' in o.influencer ? o.influencer.fixed : rounded(q.food,o.influencer.percent));
  }
  if (snapshot.cancelled || snapshot.feesWaivedAfterSettlement) assessed=0n;
  const restaurant=foodPay+credit-merchantCosts-assessed;
  const helloDrop=commission+assessed-influencer-(stripe-merchantStripe)-dispute+merchantDispute-platformRefund-credit+deduction;
  const difference=payments-refunds-restaurant-influencer-stripe-dispute-tax-helloDrop;
  const sentTax = BigInt(integer(taxSent === undefined ? 0 : taxSent,'previously transferred tax'));
  if (remitter !== 'restaurant' && sentTax !== 0n) throw new RangeError('unexpected restaurant tax transfer');
  const taxBalance = (remitter === 'restaurant' ? tax : 0n) - sentTax;
  const taxTransfer = amount(taxBalance > 0n ? taxBalance : 0n);
  // Reversed tax already sent is recovered only from food proceeds.
  const taxClawback = taxBalance < 0n ? -taxBalance : 0n;
  const cash=payout(foodPay+credit-transferred,assessed,merchantCosts+taxClawback,options.olderDebts??[]);
  return {payments:amount(payments),refunds:amount(refunds),restaurant:amount(restaurant),influencer:amount(influencer),
    stripe:amount(stripe),dispute:amount(dispute),tax:amount(tax),helloDrop:amount(helloDrop),difference:amount(difference),
    charged:amount(assessed),taxTransfer,snapshot,...cash};
}
export function providerDifference(result: {payments:number; refunds:number; stripe:number; dispute:number}, observed: typeof result) {
  function delta(key: keyof typeof result) {
    return amount(BigInt(integer(observed[key],key))-BigInt(integer(result[key],key)));
  }
  const deltas={payments:delta('payments'),refunds:delta('refunds'),stripe:delta('stripe'),dispute:delta('dispute')};
  return {deltas,balanced:Object.values(deltas).every(v=>v===0)};
}
+maxPriceDollars);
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
export function allocateCommission(orders: ReadonlyArray<{ id: string; food: number }>, bps: number): readonly Allocation[] {
  rate(bps);
  const ids = new Set<string>();
  const rows = orders.map(({ id, food }) => {
    if (typeof id !== 'string' || !id.trim() || ids.has(id)) throw new RangeError('missing or duplicate order ID');
    ids.add(id);
    const product = BigInt(integer(food, 'food')) * BigInt(bps);
    return { id, food, commission: amount(product / 10000n), remainder: Number(product % 10000n) };
  });
  const totalFood = rows.reduce((sum, r) => sum + BigInt(r.food), 0n);
  const target = (totalFood * BigInt(bps) + 5000n) / 10000n;
  const extra = amount(target - rows.reduce((sum, r) => sum + BigInt(r.commission), 0n));
  rows.sort((a, b) => b.remainder - a.remainder || (a.id < b.id ? -1 : 1));
  return Object.freeze(rows.map(({ id, food, commission }, i) => Object.freeze({ id, food, commission: commission + Number(i < extra) })));
}

export function commissionReversal(row: Allocation, outcome: Outcome) {
  return outcome === 'restaurantRefund' && row.commission > 0 ? -row.commission : 0;
}

const outcomes: readonly Outcome[] = ['pickedUp', 'noShow', 'goodwill', 'helloDropError', 'lostDispute', 'restaurantRefund', 'latePayment'];

function choice<T extends string>(value: T, valid: readonly T[], field: string) {
  if (!valid.includes(value)) throw new RangeError(field);
}
function optionalFlag(value: unknown, field: string) {
  if (value !== undefined && typeof value !== 'boolean') throw new RangeError(field);
}
function id(value: string) {
  if (typeof value !== 'string' || !value.trim()) throw new RangeError('invalid ID');
}
function validate(terms: Terms, orders: readonly Order[]) {
  quote(terms.price, 1, terms.tax);
  choice(terms.restaurantRefundDisputePayer ?? 'helloDrop', ['helloDrop', 'restaurant'], 'dispute payer');
  rate(terms.commissionRate);
  rate(terms.stripeRate);
  integer(terms.stripeFlat, 'fixed processing fee');
  choice(terms.restaurantFee.mode, ['none', 'drop', 'order'], 'restaurant fee mode');
  choice(terms.restaurantFee.shortfall, ['waive', 'carry'], 'fee shortfall');
  integer(terms.restaurantFee.cents, 'restaurant fee');
  const ids = new Set<string>();
  for (const order of orders) {
    id(order.id);
    if (ids.has(order.id)) throw new RangeError('duplicate order');
    ids.add(order.id);
    choice(order.outcome, outcomes, 'order outcome');
    optionalFlag(order.reverseTax, 'reverseTax');
    optionalFlag(order.restaurantPaysStripe, 'restaurantPaysStripe');
    if (order.actualStripeFee !== undefined) integer(order.actualStripeFee, 'actual processing fee');
    if (order.disputeFee !== undefined || order.outcome === 'lostDispute') integer(order.disputeFee!, 'dispute fee');
    if (order.additionalDisputeFees !== undefined) {
      if (!Array.isArray(order.additionalDisputeFees) || order.disputeFee === undefined) throw new RangeError('additional dispute fees');
      for (const charge of order.additionalDisputeFees) integer(charge, 'additional dispute fee');
    }
    const pay = order.influencer;
    if (pay !== undefined) {
      if (!pay || typeof pay !== 'object' || Object.keys(pay).length !== 1) throw new RangeError('influencer terms');
      if ('fixed' in pay) integer(pay.fixed, 'fixed influencer pay');
      else if ('percent' in pay) rate(pay.percent);
      else throw new RangeError('influencer terms');
    }
  }
}

export type Debt = Readonly<{ id: string; incurredAt: number; cents: number }>;
// For a restatement, olderDebts is the opening debt list for this Drop and
// previouslyTransferred is cumulative food cash. previouslyTransferredTax tracks tax cash separately.
// remainingDebts is a replacement balance, never an additional collection.
// This draft calculator has no deployed ledger. Never import a combined historical
// payout as food: split it from the provider ledger first, even when tax sent was 0.
// A stored snapshot is the calculator payload only. Keep DB metadata outside it.
type Options = {
  wholeDropCancelled?: boolean; restaurantCredit?: number; costDeduction?: number;
  olderDebts?: readonly Debt[]; previouslyTransferred?: number; previouslyTransferredTax?: number; remitter?: 'restaurant' | 'helloDrop';
};
type FeeRow = Readonly<{id: string; cents: number}>;
export type Settlement = Readonly<{
  remitter: 'restaurant' | 'helloDrop';
  allocations: readonly Allocation[]; orderIds: readonly string[];
  latePaymentIds?: readonly string[];
  perOrderFees: readonly FeeRow[]; flatFee: number; termsKey: string; cancelled: boolean; feesWaivedAfterSettlement?: true;
}>;

function termsKey(t: Terms) {
  return JSON.stringify([t.price,t.tax.mode,t.tax.rate,t.commissionRate,t.stripeRate,t.stripeFlat,
    t.restaurantFee.mode,t.restaurantFee.cents,t.restaurantFee.shortfall,
    ...(t.restaurantRefundDisputePayer === 'restaurant' ? ['restaurant'] : [])]);
}

function allocateFees(terms: Terms, allocations: readonly Allocation[], cancelled: boolean) {
  const rule = terms.restaurantFee;
  let available = allocations.reduce((sum, r) => sum + BigInt(r.food - r.commission), 0n);
  function assess() {
    const nominal = BigInt(rule.cents);
    const fee = rule.shortfall === 'carry' || available >= nominal ? nominal : available;
    available = available > fee ? available - fee : 0n;
    return amount(fee);
  }
  // Stable order also fixes which order owns a partially waived fee.
  const ids = allocations.map(r => r.id).sort();
  const perOrderFees = !cancelled && rule.mode === 'order' ? ids.map(id => ({id, cents: assess()})) : [];
  const flatFee = !cancelled && rule.mode === 'drop' ? assess() : 0;
  return {flatFee, perOrderFees};
}
function freezeSnapshot(snapshot: Settlement): Settlement {
  return Object.freeze({
    ...snapshot, orderIds: Object.freeze([...snapshot.orderIds]),
    latePaymentIds: Object.freeze([...(snapshot.latePaymentIds ?? [])]),
    allocations: Object.freeze(snapshot.allocations.map(r => Object.freeze({...r}))),
    perOrderFees: Object.freeze(snapshot.perOrderFees.map(r => Object.freeze({...r})))
  });
}
function retainsFood(outcome: Outcome) { return outcome !== 'restaurantRefund' && outcome !== 'latePayment'; }

function validateSnapshot(t: Terms, orders: readonly Order[], s: Settlement) {
  if (!s || s.termsKey !== termsKey(t)) throw new RangeError('settlement terms mismatch');
  choice(s.remitter,['restaurant','helloDrop'],'stored tax remitter required');
  const fields = ['remitter','allocations','orderIds','latePaymentIds','perOrderFees','flatFee','termsKey','cancelled','feesWaivedAfterSettlement'];
  if (Object.keys(s).some(key => !fields.includes(key)) ||
      ('feesWaivedAfterSettlement' in s && s.feesWaivedAfterSettlement !== true) ||
      !Array.isArray(s.orderIds) || !Array.isArray(s.allocations) || !Array.isArray(s.perOrderFees) ||
      ('latePaymentIds' in s && !Array.isArray(s.latePaymentIds)) ||
      s.allocations.some(row => !row || Object.keys(row).some(key => !['id','food','commission'].includes(key))) ||
      s.perOrderFees.some(row => !row || Object.keys(row).some(key => !['id','cents'].includes(key)))) {
    throw new RangeError('invalid stored settlement fields');
  }
  integer(s.flatFee,'invalid stored flat fee');
  for (const key of [...s.orderIds,...(s.latePaymentIds ?? [])]) id(key);
  for (const row of s.perOrderFees) {
    id(row.id);
    integer(row.cents,'invalid stored order fee');
  }
  const all = new Map(orders.map(o => [o.id,o]));
  const originalIds = new Set(s.orderIds);
  if (originalIds.size !== s.orderIds.length ||
    orders.some(o => !originalIds.has(o.id) && o.outcome !== 'latePayment') ||
    s.orderIds.some(key => !all.has(key))) throw new RangeError('settled order set changed');
  const allocatedIds = new Set(s.allocations.map(row => row.id));
  // Older snapshots identify sales but cannot distinguish late receipts from restaurant refunds.
  if (!s.latePaymentIds && s.orderIds.some(key => !allocatedIds.has(key))) {
    throw new RangeError('original late payment classification required');
  }
  const lateIds = new Set(s.latePaymentIds ?? []);
  if (lateIds.size !== (s.latePaymentIds?.length ?? 0) ||
      [...lateIds].some(key => !originalIds.has(key) || allocatedIds.has(key))) {
    throw new RangeError('invalid stored late payment classification');
  }
  for (const order of orders) {
    if (originalIds.has(order.id) && (order.outcome === 'latePayment') !== lateIds.has(order.id)) {
      throw new RangeError('settled sale cannot become a late payment or change its original late payment classification');
    }
  }
  // Validate original shares against original food only. Never apportion using updated outcomes.
  const expected = new Map(allocateCommission(s.allocations, t.commissionRate).map(r => [r.id,r.commission]));
  for (const r of s.allocations) {
    const o = all.get(r.id);
    if (!originalIds.has(r.id) || !o || r.food !== quote(t.price,o.units,t.tax).food || expected.get(r.id) !== r.commission)
      throw new RangeError('invalid stored commission allocation');
  }
  if (orders.some(o => retainsFood(o.outcome) && !expected.has(o.id))) throw new RangeError('missing original allocation');
  if (typeof s.cancelled !== 'boolean') throw new RangeError('invalid settlement state');
  const normal = allocateFees(t,s.allocations,s.cancelled);
  if (s.flatFee !== normal.flatFee || s.perOrderFees.length !== normal.perOrderFees.length ||
    normal.perOrderFees.some((row,i) => row.id !== s.perOrderFees[i].id || row.cents !== s.perOrderFees[i].cents))
    throw new RangeError('invalid original fee allocation');
}

function payout(available: bigint, currentFee: bigint, currentCosts: bigint, debts: readonly Debt[]) {
  const ids = new Set<string>();
  for (const d of debts) {
    id(d.id);
    if (ids.has(d.id)) throw new RangeError('duplicate debt');
    ids.add(d.id);
    integer(d.incurredAt,'debt date');
    integer(d.cents,'debt amount');
  }
  let cash = available > 0n ? available : 0n;
  function collect(due: bigint) {
    const paid = cash < due ? cash : due;
    cash -= paid;
    return due - paid;
  }
  const feeDebt = collect(currentFee);
  const older = [...debts].sort((a,b) => a.incurredAt - b.incurredAt || (a.id < b.id ? -1 : 1));
  const remainingDebts = older.map(d => ({...d,cents:amount(collect(BigInt(d.cents)))})).filter(d => d.cents > 0);
  const costDebt = collect(currentCosts + (available < 0n ? -available : 0n));
  const owed = remainingDebts.reduce((sum,d) => sum + BigInt(d.cents),feeDebt + costDebt);
  return {transfer:amount(cash), owed:amount(owed), feeDebt:amount(feeDebt), costDebt:amount(costDebt), remainingDebts};
}

// Preview / first settlement. Persist the returned snapshot for future restatements.
export function calculateDrop(t: Terms, orders: readonly Order[], options: Options = {}) {
  validate(t,orders);
  const eligible = orders.filter(o => retainsFood(o.outcome)).map(o => ({id:o.id,food:quote(t.price,o.units,t.tax).food}));
  const allocations = allocateCommission(eligible,t.commissionRate);
  const cancelled = options.wholeDropCancelled ?? false;
  const fees = allocateFees(t,allocations,cancelled);
  const snapshot = freezeSnapshot({remitter:options.remitter ?? 'helloDrop',termsKey:termsKey(t),orderIds:orders.map(o=>o.id),latePaymentIds:orders.filter(o=>o.outcome==='latePayment').map(o=>o.id),allocations,cancelled,...fees});
  return summarize(t,orders,options,snapshot);
}

// Post-settlement entry point requires the original snapshot, including fees.
export function restateDrop(t: Terms, orders: readonly Order[], original: Settlement, options: Options = {}) {
  validate(t,orders);
  validateSnapshot(t,orders,original);
  const waiver = options.wholeDropCancelled ? {feesWaivedAfterSettlement: true as const} : {};
  const snapshot = freezeSnapshot({...original, ...waiver, orderIds: orders.map(order => order.id),
    latePaymentIds: orders.filter(order => order.outcome === 'latePayment').map(order => order.id)});
  return summarize(t,orders,options,snapshot,true);
}
function summarize(t: Terms, orders: readonly Order[], options: Options, snapshot: Settlement, restatement = false) {
  optionalFlag(options.wholeDropCancelled,'whole Drop cancellation');
  const remitter = snapshot.remitter;
  if (options.remitter !== undefined && options.remitter !== remitter)
    throw new RangeError('settlement tax remitter mismatch');
  // A missing ledger value is unknown, not proof that no cash was sent.
  const foodSent = options.previouslyTransferred, taxSent = options.previouslyTransferredTax;
  if (remitter === 'restaurant' && (restatement || foodSent !== undefined || taxSent !== undefined) &&
      (foodSent === undefined || taxSent === undefined))
    throw new RangeError('split prior food and tax transfers required');
  choice(remitter,['restaurant','helloDrop'],'tax remitter');
  const credit = BigInt(integer(options.restaurantCredit ?? 0,'credit'));
  const deduction = BigInt(integer(options.costDeduction ?? 0,'deduction'));
  const transferred = BigInt(integer(foodSent === undefined ? 0 : foodSent,'previously transferred'));
  const shares = new Map(snapshot.allocations.map(r => [r.id,BigInt(r.commission)]));
  const fees = new Map(snapshot.perOrderFees.map(r => [r.id,BigInt(r.cents)]));
  let payments=0n, refunds=0n, foodPay=0n, influencer=0n, stripe=0n, dispute=0n, tax=0n;
  let commission=0n, merchantCosts=deduction, merchantStripe=0n, merchantDispute=0n, platformRefund=0n, assessed=BigInt(snapshot.flatFee);
  for (const o of orders) {
    const q=quote(t.price,o.units,t.tax);
    const fee=o.actualStripeFee === undefined ? BigInt(rounded(q.total,t.stripeRate)) + BigInt(t.stripeFlat) : BigInt(o.actualStripeFee);
    payments += BigInt(q.total);
    stripe += fee;
    if (retainsFood(o.outcome)) {
      const share=shares.get(o.id)!;
      commission += share;
      foodPay += BigInt(q.food)-share;
      assessed += fees.get(o.id) ?? 0n;
    }
    if (o.outcome === 'pickedUp' || o.outcome === 'noShow') tax += BigInt(q.tax);
    else {
      refunds += BigInt(q.total);
      if (retainsFood(o.outcome)) platformRefund += BigInt(q.food);
      if (o.reverseTax === false) {
        tax += BigInt(q.tax);
        if (o.outcome === 'restaurantRefund') merchantCosts += BigInt(q.tax);
        else platformRefund += BigInt(q.tax);
      }
    }
    if (o.restaurantPaysStripe && o.outcome === 'restaurantRefund') { merchantCosts += fee; merchantStripe += fee; }
    const disputeCharges = (o.additionalDisputeFees ?? []).reduce((sum, charge) => sum + BigInt(charge), BigInt(o.disputeFee ?? 0));
    dispute += disputeCharges;
    if (o.outcome === 'restaurantRefund' && t.restaurantRefundDisputePayer === 'restaurant') {
      merchantCosts += disputeCharges;
      merchantDispute += disputeCharges;
    }
    if (o.outcome === 'pickedUp' && o.influencer)
      influencer += BigInt('fixed' in o.influencer ? o.influencer.fixed : rounded(q.food,o.influencer.percent));
  }
  if (snapshot.cancelled || snapshot.feesWaivedAfterSettlement) assessed=0n;
  const restaurant=foodPay+credit-merchantCosts-assessed;
  const helloDrop=commission+assessed-influencer-(stripe-merchantStripe)-dispute+merchantDispute-platformRefund-credit+deduction;
  const difference=payments-refunds-restaurant-influencer-stripe-dispute-tax-helloDrop;
  const sentTax = BigInt(integer(taxSent === undefined ? 0 : taxSent,'previously transferred tax'));
  if (remitter !== 'restaurant' && sentTax !== 0n) throw new RangeError('unexpected restaurant tax transfer');
  const taxBalance = (remitter === 'restaurant' ? tax : 0n) - sentTax;
  const taxTransfer = amount(taxBalance > 0n ? taxBalance : 0n);
  // Reversed tax already sent is recovered only from food proceeds.
  const taxClawback = taxBalance < 0n ? -taxBalance : 0n;
  const cash=payout(foodPay+credit-transferred,assessed,merchantCosts+taxClawback,options.olderDebts??[]);
  return {payments:amount(payments),refunds:amount(refunds),restaurant:amount(restaurant),influencer:amount(influencer),
    stripe:amount(stripe),dispute:amount(dispute),tax:amount(tax),helloDrop:amount(helloDrop),difference:amount(difference),
    charged:amount(assessed),taxTransfer,snapshot,...cash};
}
export function providerDifference(result: {payments:number; refunds:number; stripe:number; dispute:number}, observed: typeof result) {
  function delta(key: keyof typeof result) {
    return amount(BigInt(integer(observed[key],key))-BigInt(integer(result[key],key)));
  }
  const deltas={payments:delta('payments'),refunds:delta('refunds'),stripe:delta('stripe'),dispute:delta('dispute')};
  return {deltas,balanced:Object.values(deltas).every(v=>v===0)};
}
