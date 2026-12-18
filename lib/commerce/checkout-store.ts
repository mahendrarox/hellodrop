// Private candidate. This is not an RPC client or a customer endpoint.
// Only a future reviewed server connection can provide this SQL executor.
export type CheckoutClaim = {
  id:string; run_id:string; offer_version:string; title:string; units:number;
  unit_amount_cents:number; amount_cents:number; status:"held"|"paid"|"expired"|"refund_pending"|"refunded"|"used";
  created_at:Date|string; hold_expires_at:Date|string; session_ref:string|null;
  payment_ref:string|null; cancelled:boolean;
  attributed_creator_id?:string|null; visit_id?:string|null; attribution_source?:"browser"|"verified"|null;
};
export type HoldRequest={runId:string;offerVersion:string;phone:string;browserId:string;units:number};
export type Binding={claimId:string;runId:string;offerVersion:string;sessionId:string;amount:number};
export type Resolution=Binding & ({outcome:"expired"}|{outcome:"paid";paymentId:string;completedAt:Date});
export interface CheckoutStore {
  hold(input:HoldRequest):Promise<CheckoutClaim>;
  bind(input:Binding):Promise<CheckoutClaim>;
  resolve(input:Resolution):Promise<CheckoutClaim>;
  work(limit:number):Promise<CheckoutClaim[]>;
  defer(id:string):Promise<void>;
}
type Query = <T>(sql:string,values:unknown[])=>Promise<{rows:T[]}>;
function one<T>(rows:T[]):T {
  if(rows.length!==1)throw new Error("Unexpected checkout store result");
  return rows[0];
}
export function createCheckoutStore(query:Query):CheckoutStore {
  return {
    async hold(r){return one((await query<CheckoutClaim>(
      "select * from hd_inventory.take_hold($1,$2,$3,$4,$5)",[r.runId,r.offerVersion,r.phone,r.browserId,r.units])).rows)},
    async bind(b){return one((await query<CheckoutClaim>(
      "select * from hd_inventory.bind_checkout_session($1,$2,$3,$4,$5)",
      [b.claimId,b.runId,b.offerVersion,b.sessionId,b.amount])).rows)},
    async resolve(b){return one((await query<CheckoutClaim>(
      "select * from hd_inventory.resolve_checkout($1,$2,$3,$4,$5,$6,$7,$8)",
      [b.claimId,b.runId,b.offerVersion,b.sessionId,b.amount,b.outcome,
      b.outcome==="paid"?b.paymentId:null,b.outcome==="paid"?b.completedAt:null])).rows)},
    async work(limit){return (await query<CheckoutClaim>("select * from hd_inventory.checkout_work($1)",[limit])).rows},
    async defer(id){await query("select hd_inventory.defer_checkout_check($1)",[id])}
  };
}
