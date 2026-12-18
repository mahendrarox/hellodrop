import type { CheckoutClaim, CheckoutStore, HoldRequest } from "./checkout-store";
import { normalizeUSPhone, paymentEvent, verifyStripeEvent, decodeSession, type Session, type TestStripe } from "./stripe-test";
const SAFE_REPLAY_MS=23*60*60*1000; // Stripe idempotency horizon: leave safety margin.
function compare(c:CheckoutClaim,s:Session){
  const b=s.binding;
  if(b.claimId!==c.id||b.runId!==c.run_id||b.offerVersion!==c.offer_version||b.amount!==c.amount_cents||
    (c.session_ref!==null&&c.session_ref!==b.sessionId))throw new Error("Stripe does not match immutable hold");
}
function expired(s:Session){
  // A terminal checkout, no money, and no potentially payable PI.
  return s.status==="expired"&&s.paymentStatus==="unpaid"&&
    (s.paymentId===null||s.paymentIntentStatus==="canceled");
}
export function createCheckoutService(store:CheckoutStore,stripe:TestStripe,now=Date.now){
  async function recover(c:CheckoutClaim):Promise<Session>{
    if(c.session_ref===null && now()-new Date(c.created_at).getTime()>=SAFE_REPLAY_MS)
      throw new Error("Ambiguous session outside safe replay horizon");
    const s=c.session_ref?await stripe.retrieve(c.session_ref):await stripe.create(c);
    compare(c,s);
    await store.bind(s.binding);
    return s;
  }
  async function reconcile(c:CheckoutClaim):Promise<void>{
    let s=await recover(c);
    const mustExpire=c.cancelled||now()>=new Date(c.hold_expires_at).getTime();
    if(mustExpire&&s.status==="open"){
      // Even if expire fails because payment won, reread. An outage throws and
      // the ledger remains held. Never release on a response to expire alone.
      try{await stripe.expire(s.binding.sessionId)}catch{/* resolve by authoritative read */}
      s=await stripe.retrieve(s.binding.sessionId);
      compare(c,s);
    }
    if(expired(s)){await store.resolve({...s.binding,outcome:"expired"});return;}
    if(s.status==="complete"&&s.paymentStatus==="paid"){
      const result=await stripe.completion(s,c.created_at);
      if(!result)throw new Error("Provider completion timestamp unavailable");
      await store.resolve(result);return;
    }
    if(mustExpire)throw new Error('Provider outcome still unresolved');
  }
  return {
    // Only trusted server code may supply browserId from a server-minted cookie.
    // The store/adapter are intentionally disconnected from public routes.
    async start(input:HoldRequest):Promise<{state:"checkout";url:string}|{state:"checking"}>{
      if(!Number.isInteger(input.units)||input.units<1||input.units>4)throw new Error("Invalid quantity");
      const c=await store.hold({...input,phone:normalizeUSPhone(input.phone)});
      if(c.status!=="held"||c.cancelled||now()>=new Date(c.hold_expires_at).getTime())return {state:"checking"};
      const s=await recover(c);
      // Stripe creation may have raced a cancellation or hold deadline.
      const latest=await store.bind(s.binding);
      if(latest.status!=="held"||latest.cancelled||now()>=new Date(latest.hold_expires_at).getTime()||
        s.status!=="open"||s.paymentStatus!=="unpaid"||!s.url)return {state:"checking"};
      return {state:"checkout",url:s.url};
    },
    // Route adapter must return success ONLY after this resolves, and retry
    // (5xx) on DB/provider errors. No acknowledgement-and-drop.
    async notice(raw:Buffer,signature:string,secret:string):Promise<void>{
      const event=verifyStripeEvent(raw,signature,secret,now());
      const result=paymentEvent(event);
      if(result){await store.resolve(result);return;}
      if(event.type==="checkout.session.expired"){
        const hint=decodeSession(event.data.object);
        const current=await stripe.retrieve(hint.binding.sessionId);
        if(JSON.stringify(current.binding)!==JSON.stringify(hint.binding))throw new Error("Conflicting Stripe expiry evidence");
        if(expired(current))await store.resolve({...current.binding,outcome:"expired"});
        else throw new Error("Stripe expiry not yet confirmed; reconcile");
      }
    },
    async runDue(limit=50):Promise<{checked:number;errors:{claimId:string;code:string}[]}>{
      const claims=await store.work(limit),errors:{claimId:string;code:string}[]=[];
      for(const c of claims){
        try{await reconcile(c)}catch{errors.push({claimId:c.id,code:"CHECKOUT_RECONCILIATION_REQUIRED"});}
        finally{
          // Schedule retry even after an ambiguous provider or DB failure.
          // If this fails, surface it, and the existing due record stays visible.
          try{await store.defer(c.id)}catch{errors.push({claimId:c.id,code:"CHECKOUT_RETRY_SCHEDULE_FAILED"});}
        }
      }
      return {checked:claims.length,errors};
    }
  };
}
