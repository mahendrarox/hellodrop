// #321: isolated scoped SQL adapter and simulated refund worker. No API route,
// network sender or live Stripe refund invocation is connected to this file.
import type { SqlCandidateConnection } from "./sql-checkout-store-candidate";

export function cashierCode(input:string,trustedOrigin:string):string {
  const value=input.trim();
  if(/^[A-Fa-f0-9]{12}$/.test(value))return value.toUpperCase();
  if(/^[a-f0-9]{64}$/.test(value))return value;
  // Reuse DealsPro URL-token scan pattern, not its unscoped order lookup.
  // Only a URL belonging to the configured HelloDrop origin and pass path.
  const u=new URL(value),base=new URL(trustedOrigin);
  const match=/^\/pass\/([a-f0-9]{64})$/.exec(u.pathname);
  if(u.origin!==base.origin||u.username||u.password||u.search||u.hash||!match)throw new Error("Invalid pickup code");
  return match[1];
}

type RedemptionResult={status:string;usedAt?:string;drop?:string;units?:number};
export function cashierCandidate(db:SqlCandidateConnection){
  const one=async(sql:string,params:unknown[]=[]) => (await db.query(sql,params)).rows[0]?.value;
  return {
    async redeem(code:string,offlineList:string|null=null,pickupTime:string|null=null){
      return await one("select hd_inventory.redeem_test_pass($1,$2,$3) value",[code,offlineList,pickupTime]) as RedemptionResult;
    },
    async cantFulfil(code:string,reason:"ran_out"|"wrong_item"|"refused_valid_pass"){
      return String(await one("select hd_inventory.cannot_fulfil_test_pass($1,$2) value",[code,reason]));
    },
    async pickupList(run:string){return await one("select hd_inventory.issue_test_pickup_list($1) value",[run]);},
    async pickupListStatus(id:string){return (await db.query("select hd_inventory.test_pickup_list_status($1) value",[id])).rows.map(r=>r.value);}
  };
}
export function refundAdminCandidate(db:SqlCandidateConnection){
  const one=async(sql:string,params:unknown[]=[]) => (await db.query(sql,params)).rows[0]?.value;
  return {
    async cancel(run:string){return await one("select hd_inventory.cancel_test_run($1) value",[run])===true;},
    async closeRestaurant(restaurant:string,requestId:string){return await one("select hd_inventory.close_test_restaurant($1,$2) value",[restaurant,requestId])===true;},
    async openIncident(claim:string,reason:string){return await one("select hd_inventory.admin_open_test_incident($1,$2) value",[claim,reason])===true;},
    async refund(claim:string,incident:string|null,goodwill=false){return await one("select hd_inventory.admin_refund_test_claim($1,$2,$3) value",[claim,incident,goodwill])===true;},
    async find(search:string){return (await db.query("select hd_inventory.admin_find_test_claims($1) value",[search])).rows.map(r=>r.value);},
    async incidents(state:string|null=null,owner:string|null=null){return (await db.query("select hd_inventory.admin_test_incidents($1,$2) value",[state,owner])).rows.map(r=>r.value);},
    async resolve(id:string,note:string){return await one("select hd_inventory.admin_resolve_test_incident($1,$2) value",[id,note])===true;}
  };
}

export type RefundLease={sessionId:string;intentId:string;amountCents:number;currency:string;attempt:number;key:string;providerRef:string|null;leaseId:string;attemptCreatedAt:string};
export type TestRefundReceipt={id:string;intentId:string;amountCents:number;currency:string;livemode:false;status:"pending"|"failed"|"succeeded"};
export function refundWorkerCandidate(db:SqlCandidateConnection){
  const one=async(sql:string,params:unknown[]=[]) => (await db.query(sql,params)).rows[0]?.value;
  return {
    async lease(){return await one("select hd_inventory.lease_test_refund() value") as RefundLease|null;},
    async finish(lease:RefundLease,receipt:TestRefundReceipt){return await one("select hd_inventory.finish_test_refund($1,$2,$3::jsonb) value",[lease.sessionId,lease.leaseId,JSON.stringify(receipt)])===true;},
    async defer(lease:RefundLease){return await one("select hd_inventory.defer_test_refund($1,$2) value",[lease.sessionId,lease.leaseId])===true;},
    async expireNoShows(run:string){return Number(await one("select hd_inventory.expire_test_no_shows($1) value",[run]));}
  };
}
/** Explicit simulation only. Reuses DealsPro's full PaymentIntent refund:
 * no caller-selected amount. The fixture keeps provider idempotency records
 * independently of the worker so a worker crash/retry returns the same refund.
 * No Stripe SDK, environment credentials or remote fetch are used.
 */
export function simulatedRefundProvider(){
  const records=new Map<string,TestRefundReceipt>(), keys=new Map<string,string>();
  return {
    create(lease:RefundLease,result:TestRefundReceipt["status"]):TestRefundReceipt{
      const previous=keys.get(lease.key);
      if(previous)return {...records.get(previous)!};
      const id="re_"+lease.key.replace(/-/g,"");
      const receipt:TestRefundReceipt={id,intentId:lease.intentId,amountCents:lease.amountCents,currency:lease.currency,livemode:false,status:result};
      keys.set(lease.key,id);records.set(id,receipt);return {...receipt};
    },
    retrieve(id:string):TestRefundReceipt{const r=records.get(id);if(!r)throw new Error("Unknown simulated refund");return {...r};},
    resolve(id:string,status:"failed"|"succeeded"){const r=records.get(id);if(!r||r.status!=="pending")throw new Error("Refund not pending");r.status=status;},
    get attempts(){return records.size;}
  };
}
export async function simulateNextRefund(store:ReturnType<typeof refundWorkerCandidate>,provider:ReturnType<typeof simulatedRefundProvider>,result:TestRefundReceipt["status"],now=Date.now()){
  const job=await store.lease();if(!job)return false;
  try {
    // Never create again after the conservative idempotency horizon with an
    // unknown provider reference; require provider reconciliation.
    if(!job.providerRef&&now-Date.parse(job.attemptCreatedAt)>=23*60*60*1000)throw new Error("Unknown old refund attempt");
    const receipt=job.providerRef?provider.retrieve(job.providerRef):provider.create(job,result);
    return await store.finish(job,receipt);
  }catch{
    await store.defer(job);
    return false;
  }
}
