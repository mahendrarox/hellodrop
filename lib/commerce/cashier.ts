// Server-only factory. Caller supplies session from verified authentication,
// never from scanner input. No HTTP provider, SMS or credentials in this slice.
type Query=<T>(sql:string,params:unknown[])=>Promise<{rows:T[]}>;
export type Pickup={pass_code:string;units:number;state:string;picked_up_at:Date|string|null};
export type Failure="ran_out"|"wrong_item"|"refused"|"closed";
export type Action={action:"redeem"}|{action:"failure";reason:Failure}|{action:"offline";pickedUpAt:string};
export type Result={result:"redeemed"|"already_redeemed"|"refunded"|"refund_pending"|"expired"|"invalid_pass"|"rate_limited"|"outside_window"|"invalid_offline_time"|"cancelled";quantity:number|null;pickup_time:Date|string|null};

// Adapted from DealsPro app/scan/page.tsx. Accept only a complete canonical
// ticket URL, bare QR credential, or printed code. Never follow a scanned URL.
export function extractToken(scanned:string,origin:string){
  const s=scanned.trim();
  if(/^[a-f0-9]{12}$/i.test(s))return s.toUpperCase();
  if(/^[0-9a-f]{64}$/.test(s))return s;
  const base=new URL(origin);
  if(base.protocol!=="https:"||base.origin!==origin||!s.startsWith(origin+"/ticket/"))return "";
  const token=s.slice(origin.length+8);
  return /^[0-9a-f]{64}$/.test(token)?token:"";
}
export function cashier(query:Query,session:string,origin:string){
  return {
    async list(run:string){
      return (await query<Pickup>("select * from hd_inventory.pickup_list($1,$2)",[session,run])).rows;
    },
    async submit(run:string,input:string,action:Action){
      // Empty/invalid guesses still count in the DB session throttle.
      const credential=extractToken(input,origin);
      const time=action.action==="offline"?action.pickedUpAt:null;
      if(time!==null&&!/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d{1,3})?)?(Z|[+-]\d\d:\d\d)$/.test(time))
        throw new Error("Pickup time must include timezone");
      const rows=(await query<Result>("select * from hd_inventory.cashier_action($1,$2,$3,$4,$5,$6)",
        [session,run,credential,action.action,action.action==="failure"?action.reason:null,time])).rows;
      if(rows.length!==1)throw new Error("Missing cashier decision");
      return rows[0];
    }
  };
}
type Job={attempt_id:string;claim_id:string;payment_ref:string;amount_cents:number;provider_ref:string|null};
type Evidence={payment_intent:string;amount:number;status:"pending"|"succeeded"|"failed";id:string|null};
export type TestRefundProvider={
  // Simulation only. Reconcile an existing refund before attempting creation.
  lookup:(payment:string)=>Promise<Evidence|null>;
  create:(input:{payment_intent:string;amount:number},key:string)=>Promise<Evidence>;
};
export async function processRefund(query:Query,provider:TestRefundProvider){
  const job=(await query<Job>("select * from hd_inventory.lease_refund()",[])).rows[0];
  if(!job)return null;
  const finish=async(state:string,id:string|null)=> (await query<{applied:boolean}>(
    "select hd_inventory.finish_refund($1,$2,$3,$4,$5) applied",
    [job.attempt_id,job.payment_ref,job.amount_cents,state,id])).rows[0].applied;
  let evidence:Evidence;
  try{
    const existing=await provider.lookup(job.payment_ref);
    if(!existing&&job.provider_ref)throw new Error("Provider history incomplete");
    // DealsPro webhook's full PaymentIntent refund with a stable claim key.
    evidence=existing??await provider.create({payment_intent:job.payment_ref,amount:job.amount_cents},"refund-"+job.claim_id);
    if(evidence.payment_intent!==job.payment_ref||evidence.amount!==job.amount_cents||
      (job.provider_ref&&evidence.id!==job.provider_ref)||
      (!evidence.id&&evidence.status!=="failed")||(evidence.id&&!/^re_[A-Za-z0-9_]+$/.test(evidence.id))||
      !["succeeded","pending","failed"].includes(evidence.status))throw new Error("Unverified refund");
  }catch{
    await finish("unknown",null);
    return "reconcile";
  }
  const state=evidence.status==="succeeded"?"completed":evidence.status;
  return await finish(state,evidence.id)?state:"stale";
}
