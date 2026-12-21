import {randomBytes} from "node:crypto";

// Local test fixture only. No network, no database controls, no HTTP backdoor.
export function transport(){
  const sessions=new Map<string,any>();
  const events:unknown[]=[];
  const config={offline:false,ignoreExpiry:false,loseResponse:false};
  function paid(){
    for(const s of sessions.values())if(s.status==="open"){
      Object.assign(s,{status:"complete",payment_status:"paid",url:null,payment_intent:"pi_fixture"+s.id.slice(8)});
      events.push({id:"evt_"+s.id,type:"checkout.session.completed",livemode:false,
        created:Math.floor(Date.now()/1000),data:{object:s}});
    }
  }
  const fetcher:typeof fetch=async(input,init)=>{
    if(config.offline)throw Error("Simulated outage");
    if(new Headers(init?.headers).get("Stripe-Version")!=="2025-03-31.basil")throw Error("Unpinned provider contract");
    const u=new URL(String(input));
    if(u.host!=="api.stripe.com")throw Error("Unknown provider");
    if(u.pathname==="/v1/events")return Response.json({has_more:false,data:events});
    if(u.pathname==="/v1/checkout/sessions"){
      const f=new URLSearchParams(String(init?.body));
      const claim=f.get("metadata[claim_id]");
      if(!claim||new Headers(init?.headers).get("Idempotency-Key")!==claim)throw Error("Missing idempotency key");
      const id="cs_test_"+claim.replaceAll("-","");
      if(!sessions.has(id))sessions.set(id,{id,object:"checkout.session",livemode:false,
        mode:"payment",amount_total:Number(f.get("line_items[0][price_data][unit_amount]"))*Number(f.get("line_items[0][quantity]")),
        currency:"usd",metadata:{claim_id:claim},client_reference_id:f.get("client_reference_id"),
        status:"open",payment_status:"unpaid",url:"https://checkout.stripe.com/c/pay/"+id+"#"+randomBytes(4).toString("hex")});
      if(config.loseResponse)throw Error("Connection lost");
      return Response.json(sessions.get(id));
    }
    const [,id,expire]=u.pathname.match(/^\/v1\/checkout\/sessions\/(cs_test_\w+)(\/expire)?$/)??[];
    const s=sessions.get(id);
    if(!s)throw Error("Unknown session");
    if(expire&&!config.ignoreExpiry&&s.status==="open")Object.assign(s,{status:"expired",url:null});
    return Response.json(s);
  };
  return {fetcher,paid,config,sessions};
}
