import {rehearsalLedger,contributionWarning} from "../creators/drop-ledger";
import {settlementTerms} from "../drops/money-preview";
import type {Draft} from "../drops/setup";
import {calculateDrop,quote} from "../money/calculator";
import {simulatedOrderSourceReport} from "./order-source-report";
import {handles,creatorPath} from "./source-links";
import type {Batch} from "./run";

// Project accepted orders from a single generation. No second financial store,
// no payment events on reads, and no real provider, refund or payout calls.
export function testStatement(b:Batch,draft:Draft,now:number){
  const report=simulatedOrderSourceReport(b);
  const terms=settlementTerms(draft);
  if(!b.practice||terms.price!==b.practice.price||terms.tax.rate!==b.practice.tax.rate||
     terms.tax.mode!==b.practice.tax.mode||draft.name!==b.practice.name)throw Error("Wrong publication terms");
  const prior=(b.history??[]).flatMap(h=>h.orders.flatMap(o=>
    o.paid&&o.code&&!o.stripe&&o.verifiedCustomer?[o.verifiedCustomer]:[]));
  const policy=b.attributionPolicy?.version===b.version?b.attributionPolicy:undefined;
  const ledger=rehearsalLedger([...prior,...(policy?.priorCustomers??[])]);
  const approved=handles.filter(id=>b.distribution?.[id]);
  const creators=approved.map(id=>({id,handle:id,identity:"test:"+id}));
  const warning=contributionWarning(draft);
  if(warning.warning&&!policy?.override)return {report,status:"loss-review" as const};
  ledger.register({draft,version:b.version,creators,override:policy?.override});

  // Completion audit order breaks ties between two payments in the same
  // millisecond and survives JSON reordering and concurrent reservations.
  const rank=new Map<string,number>();
  for(const entry of b.audit)if(entry.action==="complete"&&entry.order&&!rank.has(entry.order))rank.set(entry.order,rank.size);
  const orders=b.orders.filter(o=>o.paid!==undefined&&o.code&&!o.stripe)
    .sort((a,b)=>a.paid!-b.paid!||(rank.get(a.id)??-1)-(rank.get(b.id)??-1)||a.id.localeCompare(b.id));
  const consumed=new Set<string>();
  let pending=0,review=0;
  for(const o of orders){
    const at=o.expires-300000,credit=o.testCredit;
    // A visit is consumed once per visitor, even if its payment is refunded.
    // Only reconstruct the immutable credit captured at hold. Never infer it
    // from the reporting source or a later arrival.
    if(credit){
      const owner=JSON.stringify([o.buyer,credit.eventId]);
      const profile=b.distribution?.[credit.creator];
      if(consumed.has(owner)||!profile||profile.approved>credit.at||credit.at>at||
         at-credit.at>=86400000||!ledger.arrive(creatorPath(b.version,credit.creator),o.id,credit.at))
        throw Error("Conflicting visit evidence");
      consumed.add(owner);
    }
    ledger.reserve({id:o.id,version:b.version,visitor:o.id,units:o.units,at});
    const total=quote(terms.price,o.units,terms.tax).total;
    const stripe=calculateDrop(terms,[{id:o.id,units:o.units,outcome:"pickedUp"}],{remitter:draft.remitter}).stripe;
    ledger.accept(o.id,{intent:"simulated:"+o.id,total,stripe,identity:o.verifiedCustomer});
    if(o.customerRefund)ledger.finish(o.id,"customerCancelled",o.customerRefund.at);
    else if(o.refund!==undefined)ledger.finish(o.id,"restaurantRefund");
    else if(o.used!==undefined){
      ledger.finish(o.id,"pickedUp");
      if(credit&&!o.verifiedCustomer&&b.distribution?.[credit.creator]?.suspended===undefined)review++;
    }else if(b.pickupSlot&&now>=b.pickupSlot.end)ledger.finish(o.id,"noShow");
    else pending++;
  }
  for(const id of approved)if(b.distribution?.[id]?.suspended!==undefined)ledger.suspend(id);
  if(pending||review)return {report,status:"pending" as const,pending,review};
  const result=ledger.statement(b.version);
  if(result.difference!==0||result.expected.payments!==report.totals.grossCents||
     result.expected.refunds!==report.totals.refundCents)throw Error("Order totals do not reconcile");
  return {report,status:"calculated" as const,result};
}
