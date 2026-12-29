"use client";
import {useRouter} from "next/navigation";
import {useState,useEffect} from "react";
import {LogoLockup} from "./logo-lockup";
import type {Role} from "../lib/simulation/access";
import css from "./rehearsal/journey.module.css";

type Order={total?:number;dish?:string;reviewRefund?:boolean;failed?:boolean;attempt:number;refunding?:boolean;id:string;units:number;used?:number;refund?:number;creator?:string;amount?:number;state?:string;reason?:string};
type Metrics={status:"pending"|"approved"|"suspended";opens:number;claims:number;pickups:number;refunds:number;first:number;returning:number;recorded:number};
type Report={leadMinutes?:number;closesAt?:number;stats?:Metrics;creators?:Record<string,Metrics>;stripe?:boolean;pending?:number;version:string;quantity:number;confirmed?:number;opened?:number;paused?:boolean;
  cancelled?:number;ended?:boolean;gross:number;refunds:number;restaurant:number;orders:Order[];
  active?:boolean;earnings:{state:string;amount:number}[]};
const money=(c:number)=>"$"+(c/100).toFixed(2);
const link=(creator:string)=>"https://staging-site.hellodrop.ai/from/"+creator;
function Results({stats:s}:{stats?:Metrics}){
  if(!s)return null;
  return <div>
    <strong>{s.status}</strong>
    <p>{s.opens} qualifying visits · {s.claims} accepted orders · {s.pickups} pickups · {s.refunds} refunds</p>
    <p>{s.first} first orders · {s.returning} returning orders · {money(s.recorded)} recorded</p>
  </div>;
}
function Share({name}:{name:string}){
  const [notice,setNotice]=useState("");
  const message="Ad · Test partnership with HelloDrop. Private rehearsal only. I may earn simulated commission after pickup. Try the Biryani Family Tray in Prosper. "+link(name);
  const copy=async(text:string)=>{
    try{await navigator.clipboard.writeText(text);setNotice(text===message?"Message copied.":"Link copied.");}
    catch{setNotice("Press and hold the text to copy.");}
  };
  return <><p>For invited testers only. Keep passwords private. Do not post publicly.</p>
    <a href={link(name)}>@{name} · Test referral</a>
    <button onClick={()=>void copy(link(name))}>Copy @{name} link</button>
    <details><summary>Practice sharing</summary>
      <p>In the real campaign, use a Story sticker, a bio link, a direct message or a reply to the keyword TRAY. HelloDrop does not send messages for you.</p>
      <p>Mark paid partnerships and disclose incentives beside the link and in your video. This example is for private testing only.</p>
      <p style={{overflowWrap:"anywhere"}}>{message}</p>
      <button onClick={()=>void copy(message)}>Copy test message</button>
    </details>
    <small role="status">{notice}</small>
    <p>Open and claim in the same browser. Switching browsers or devices can lose referral credit.</p></>;
}
export function Panel({role,creator,ticket,card}:{role:Role;card?:{seller:string;name:string;version:string};creator?:string;ticket?:string}){
  const router=useRouter();
  const dish="/prosper/saffron-table/biryani";
  const [ready,setReady]=useState(false);
  const [moving,setMoving]=useState(false);
  useEffect(()=>{
    // Only the public-facing dish shell. Never prefetch a visit or a claim.
    if(role==="customer")router.prefetch(dish);
    setReady(true);
  },[role,router]);
  useEffect(()=>{
    if(!moving)return;
    const slow=setTimeout(()=>location.replace(dish),9000);
    return ()=>clearTimeout(slow);
  },[moving]);
  const [report,setReport]=useState<Report>();
  const [codes,setCodes]=useState<Record<string,string>>();
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const [quantity,setQuantity]=useState("25");
  const [leadMinutes,setLeadMinutes]=useState("240");
  async function send(action:string,id?:string){
    if(busy)return;
    setBusy(true);setNotice("");
    try{
      const res=await fetch(card?"/api/simulation?run=studio":"/api/simulation",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({action,id,previous:action==="retry-refund"?String(report?.orders.find(row=>row.id===id)?.attempt):undefined,version:report?.version??card?.version,quantity:Number(quantity),...(action==="draft"?{leadMinutes:Number(leadMinutes)}:{}),creator,ticket})});
      if(!res.ok){
        const error=await res.json().catch(()=>({}));
        if(error.error==="lead"){setNotice("Allow at least 75 minutes for preparation and final count. Enter a whole number of minutes.");return;}
        if(error.error==="cutoff"){setNotice("The selected cutoff has already passed. Adjust the lead time or schedule a later pickup before publishing.");return;}
        if(error.error==="limit"){setNotice("This private rehearsal reached its test limit. Contact Studio.");return;}
        setNotice(action==="visit"?"This test link expired or the batch is closed. Reopen the creator link.":"Couldn’t confirm this change. Refresh and check the latest status.");return;}
      const data=await res.json();
      if(action==="visit"){setMoving(true);router.replace(dish);return;}
      if(id==="codes"){setCodes(data);return;}
      if(card&&(data.version!==card.version||!data.stripe))throw Error("Offer changed");
      setReport(data);
      if(data.quantity)setQuantity(String(data.quantity));
      if(data.leadMinutes)setLeadMinutes(String(data.leadMinutes));
    }catch{setNotice("Connection interrupted. Refresh to check the result.");}
    finally{setBusy(false);}
  }
  const refresh=()=>void send("report",role);
  useEffect(()=>{if(role!=="customer")refresh();},[]);
  useEffect(()=>{
    if(busy||!(role==="maya"||role==="leo"))return;
    const timer=setInterval(refresh,120000);
    return ()=>clearInterval(timer);
  },[busy,role]);
  const b=report;
  const button=(text:string,action:string,id?:string)=> <button className={css.primary}
    disabled={!ready||busy||moving} onClick={()=>void send(action,id)}>{text}</button>;
  if(card&&role==="studio")return <main className={css.page}><div className={css.wrap}>
    <header><LogoLockup size={74}/><h1>Test orders</h1></header>
    <p>{card.seller} · {card.name}</p><p>Stripe test mode · No real charges</p>
    <button disabled={busy} onClick={refresh}>Refresh status</button>
    {notice&&<p role="alert">{notice}</p>}
    {b&&<p>{b.orders.length} paid · {money(b.gross)} collected · {money(b.refunds)} refunded</p>}
    {b?.orders.map(o=>{
      const ref=o.id.slice(-8),total=o.total;
      if(total===undefined||o.dish!==card.name)return null;
      const retry=o.failed&&o.attempt<3;
      return <section className={css.body} key={o.id}>
        <h2>{o.units} × {o.dish} · {money(total)}</h2><p>Ref {ref}</p>
        <p>{o.refund?"Refunded":o.used?"Picked up":o.failed?"Refund failed":o.reviewRefund?"Check Stripe test mode before taking action":o.refunding?"Refund in progress":"Paid"}</p>
        {!o.refund&&!o.used&&(!o.refunding||retry)&&
         <button disabled={busy||!ready} onClick={()=>{
           if(confirm((retry?"Verify the previous failure in Stripe first. ":"")+"Refund "+money(total)+" for "+o.units+" × "+o.dish+" · "+ref+"? This disables pickup.")){
             void send(retry?"retry-refund":"refund",o.id);
           }
         }}>{retry?"Retry failed test refund":"Refund test order"}</button>}
      </section>;
    })}
  </div></main>;
  const title=role==="studio"?"First Drop":role==="restaurant"?"Confirm offer":role==="customer"?"From @"+creator:"@"+role;
  return <main className={css.page}><div className={css.wrap}>
    <header><LogoLockup size={74}/><h1>{title}</h1></header>
    <p>Private rehearsal · No real charges or earnings</p>
    <section className={css.body}>
      <h2>Biryani Family Tray</h2>
      <p>Saffron Table · Prosper · $32 per tray</p>
      {notice&&<p role="alert">{notice}</p>}
      {role==="customer"?<>
        <p>@{creator} may earn a test commission after pickup. Your price stays the same.</p>
        {button("View this Drop","visit")}
        <a href="/prosper">Continue without registering this visit</a>
      </>:<button disabled={busy} onClick={refresh}>Refresh status</button>}
      {b&&(role==="maya"||role==="leo")&&<>
        <p>DFW · $1.50 new / $0.75 returning · One earning per buyer per batch. Identity review required after pickup.</p>
        <Results stats={b.stats}/>
        {b.active?<Share name={role}/>:<p>Sharing unavailable</p>}
        <h2>My test earnings</h2>
        {b.earnings.length===0&&<p>No attributed purchases yet.</p>}
        {b.earnings.map((e,i)=><p key={i}>{money(e.amount)} · {e.state}</p>)}
      </>}
      {b&&(role==="studio"||role==="restaurant")&&<>
        <p>{b.quantity?b.quantity+" trays · 4 per test number":"No batch yet"}</p>
        {b.quantity>0&&<p>Claims close {b.leadMinutes??240} minutes before pickup{b.closesAt?" · "+new Intl.DateTimeFormat("en-US",{timeZone:"America/Chicago",weekday:"short",hour:"numeric",minute:"2-digit",timeZoneName:"short"}).format(b.closesAt):""}</p>}
        <strong role="status">{b.cancelled?"Cancelled":b.ended?"Ended":b.paused?"Paused":b.opened?"Open for testing":b.confirmed?"Restaurant confirmed":b.quantity?"Awaiting restaurant":"Draft needed"}</strong>
        {b.quantity>0&&<small>Offer {b.version.slice(0,8)} · Fixed dish, price and pickup location</small>}
        {role==="restaurant"&&<>
          {!!b.quantity&&!b.confirmed&&button("Confirm this offer","confirm")}
          {b.opened&&!b.cancelled&&<p><a href="/pickup">Open scanner</a></p>}
        </>}
        {role==="studio"&&<>
          {!b.opened&&<>
            <label>Trays for this batch (11–25)<input type="number" min={11} max={25}
              value={quantity} onChange={e=>setQuantity(e.target.value)}/></label>
            <label>Close claims before pickup (minutes)<input type="number" min={75} max={10080} value={leadMinutes} onChange={e=>setLeadMinutes(e.target.value)}/></label>
            {button(b.quantity?"Replace draft and clear approval":"Save test batch","draft")}
            <a href="https://staging-site.hellodrop.ai/pickup/offer">Restaurant review</a>
            {!!b.confirmed&&button("Publish to private staging","publish")}
          </>}
          {b.opened&&!b.cancelled&&!b.ended&&<>
            {button(b.paused?"Resume claims":"Pause claims",b.paused?"resume":"pause")}
            {!b.orders.some(o=>o.used)&&<button disabled={busy} onClick={()=>{
              if(confirm("Cancel this test batch and refund all simulated orders?"))void send("cancel");
            }}>Cancel test batch</button>}
          </>}
          {(b.ended||b.cancelled)&&!b.orders.some(o=>o.used&&(o.state==="held"||o.state==="cleared"))&&button("Archive and start a new test batch","restart")}
          <h2>Creators</h2>
          <p>DFW · $1.50 new / $0.75 returning. Test accounts only.</p>
          {["maya","leo"].map(name=><div key={name}>
            <h3>@{name}</h3>
            <Results stats={b.creators?.[name]}/>
            {!!b.opened&&!b.cancelled&&!b.ended&&b.creators?.[name]?.status==="pending"&&button("Approve @"+name,"approve",name)}
            {!!b.opened&&!b.cancelled&&b.creators?.[name]?.status==="approved"&&
              <button disabled={busy} onClick={()=>{
                if(confirm("Disable @"+name+" for this batch and void unrecorded test earnings?"))void send("suspend",name);
              }}>Suspend @{name}</button>}
            <p><a href={"https://staging-site.hellodrop.ai/creator/"+name}>@{name} dashboard</a></p>
            {codes&&<code style={{overflowWrap:"anywhere"}}>{codes[name]}</code>}
          </div>)}
          {codes?<button onClick={()=>setCodes(undefined)}>Hide test logins</button>:button("Show creator test logins","report","codes")}
          <h2>Reconciliation</h2>
          {b.stripe&&<p>Stripe test · {b.pending} pending · Refresh to reconcile</p>}
          <p>Gross {money(b.gross)} · Refunds {money(b.refunds)}</p>
          <p>Restaurant estimate {money(b.restaurant)} · 15% commission</p>
          <small>Simulated only. No transfers. Held earnings need a separate review of the test buyer and referral.</small>
          {b.orders.map((o,i)=><section key={o.id} className={css.body}>
            <strong>Order {i+1} · {o.units} × $32</strong>
            <p>{o.failed?"Refund failed · Check Stripe test mode":o.reviewRefund?"Refund needs review · Check Stripe test mode before taking action":o.refunding?"Refund pending":o.refund?"Refunded":o.used?"Picked up":"Awaiting pickup"}</p>
            {o.creator&&<p>@{o.creator} · {money(o.amount!)} · {o.state} {o.reason}</p>}
            {o.failed&&o.attempt<3&&button("Retry failed test refund","retry-refund",o.id)}
            {!o.refunding&&!o.refund&&!o.used&&<button disabled={busy} onClick={()=>{
              if(confirm("Refund this test order and invalidate its pass?"))void send("refund",o.id);
            }}>Refund test order</button>}
            {o.state==="held"&&button("Confirm test identity and referral","verify",o.id)}
            {o.state==="cleared"&&button("Record simulated payout","record",o.id)}
          </section>)}
        </>}
      </>}
    </section>
  </div></main>;
}
