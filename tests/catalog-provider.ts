import assert from "node:assert/strict";
import {createHmac,randomBytes} from "node:crypto";
type OfflineProvider={respond:(path:string,method:string,body:URLSearchParams,key:string|null)=>Promise<Response>;secret:string};
export function simulated(multiple=false){
  const secret="whsec_"+randomBytes(32).toString("hex");
  const sessions=new Map<string,{id:string;metadata:{claim_id:string};client_reference_id:string;payment_intent:string;amount_total:number;status:string;payment_status:string;url:string}>();
  const events:unknown[]=[];
  const lines:{name:string;units:number;total:number}[]=[],refunds:number[]=[];
  const results=new Map<string,object>(),keys:string[]=[];
  let next:"interrupt"|"failed"|"succeeded"="succeeded";
  const fixture:OfflineProvider={secret,async respond(path,method,body,key){
    if(path==="/v1/checkout/sessions"&&method==="POST"){
      const order=body.get("client_reference_id")!;
      assert.equal(order,key);assert.equal(body.get("metadata[claim_id]"),order);
      assert.equal(body.get("payment_intent_data[metadata][claim_id]"),order);
      const known=[...sessions.values()].find(s=>s.client_reference_id===order);
      if(known)return Response.json(known);
      const id="cs_test_"+randomBytes(8).toString("hex");
      const cents=Number(body.get("line_items[0][price_data][unit_amount]")),units=Number(body.get("line_items[0][quantity]"));
      const name=body.get("line_items[0][price_data][product_data][name]")!;
      if(multiple)assert.match(body.get("custom_text[submit][message]")!,/Tax.*Total/);
      else assert.equal(body.get("custom_text[submit][message]"),cents===5846
        ?"2 × $27.00 = $54.00 · Tax $4.46 · Total $58.46"
        :"1 × $27.00 = $27.00 · Tax $2.23 · Total $29.23");
      lines.push({name,units,total:cents*units});
      const s={id,object:"checkout.session",payment_intent:"pi_"+id,amount_total:cents*units,mode:"payment",currency:"usd",livemode:false,
        status:"open",payment_status:"unpaid",url:"https://checkout.stripe.com/c/pay/"+id,metadata:{claim_id:order},client_reference_id:order};
      sessions.set(id,s);return Response.json(s);
    }
    if(path.startsWith("/v1/events?")&&method==="GET")return Response.json({data:events,has_more:false});
    if(path==="/v1/refunds"&&method==="POST"){
      const intent=body.get("payment_intent"),amount=Number(body.get("amount"));
      const s=[...sessions.values()].find(v=>v.payment_intent===intent);
      assert.ok(s&&amount===s.amount_total&&key);
      keys.push(key);
      const known=results.get(key);
      if(known)return Response.json(known);
      const first="hd-refund-"+s.client_reference_id;
      assert.equal(key,results.has(first)?first+"-1":first);
      refunds.push(amount);
      const outcome=next;next="succeeded";
      const result={object:"refund",id:"re_"+randomBytes(8).toString("hex"),payment_intent:intent,amount,currency:"usd",livemode:false,
        status:outcome==="failed"?"failed":"succeeded"};
      results.set(key,result);
      if(outcome==="interrupt")throw Error("Response lost");
      return Response.json(result);
    }
    const s=sessions.get(path.split("/")[4]);assert.ok(s);
    if(method==="POST"&&path.endsWith("/expire"))s.status="expired";
    else assert.equal(method,"GET");
    return Response.json(s);
  }};
  function confirm(id:string,now:number,version="2025-03-31.basil"){
    const item=[...sessions.values()].find(s=>s.client_reference_id===id)!;
    assert.equal(item.status,"open");
    item.status="complete";item.payment_status="paid";
    const event={id:"evt_"+randomBytes(8).toString("hex"),api_version:version,livemode:false,created:Math.floor(now/1000),
      type:"checkout.session.completed",data:{object:{id:item.id,object:"checkout.session"}}};
    events.push(event);
    return (changes:Record<string,unknown>={})=>{
      const t=Math.floor(now/1000);
      const bytes=Buffer.from(JSON.stringify({...event,data:{object:{...event.data.object,...changes}}}));
      const header="t="+t+",v1="+createHmac("sha256",secret).update(t+".").update(bytes).digest("hex");
      return [bytes,header] as const;
    };
  }
  return {fixture,confirm,lines,refunds,keys,sessions,nextRefund:(value:"interrupt"|"failed")=>{next=value;}};
}
