import type {Batch} from "./run";
import {quote} from "../money/calculator";
import {summarizeOrderSources} from "../creators/reporting-source";

// One pinned, synthetic publication. Do not infer an accepted purchase from
// a hold, provider receipt without a pass, phone number, or a marketing click.
export function simulatedOrderSourceReport(batch:Batch){
  if(!batch.practice||batch.mode)throw Error("Not a simulated Studio publication");
  const {price,tax}=batch.practice;
  return summarizeOrderSources(batch.version,batch.orders.filter(o=>o.paid!==undefined&&!!o.code&&!o.stripe).map(o=>{
    const original=quote(price,o.units,tax);
    if(o.customerRefund&&(o.refund!==o.customerRefund.at||
      o.customerRefund.total!==original.total||o.customerRefund.tax!==original.tax))throw Error("Refund evidence mismatch");
    return {id:o.id,version:batch.version,source:o.reportingSource,grossCents:original.total,
      refundCents:o.refund===undefined?0:original.total,redeemed:o.used!==undefined};
  }));
}
