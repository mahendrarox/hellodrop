"use client";
import {useState,useEffect} from "react";
import {LogoLockup} from "./logo-lockup";
import type {Role} from "../lib/simulation/access";
import css from "./rehearsal/journey.module.css";

type Order={failed?:boolean;attempt:number;refunding?:boolean;id:string;units:number;used?:number;refund?:number;creator?:string;amount?:number;state?:string;reason?:string};
type Report={stripe?:boolean;pending?:number;version:string;quantity:number;confirmed?:number;opened?:number;paused?:boolean;
  cancelled?:number;ended?:boolean;gross:number;refunds:number;restaurant:number;orders:Order[];
  active?:boolean;earnings:{state:string;amount:number}[]};
const money=(c:number)=>"$"+(c/100).toFixed(2);
const link=(creator:string)=>"https://staging-site.hellodrop.ai/from/"+creator;
function Share({name}:{name:string}){
  const [notice,setNotice]=useState("");
  return <><a href={link(name)}>@{name} · Test referral</a>
    <button onClick={async()=>{
      try{await navigator.clipboard.writeText(link(name));setNotice("Link copied.");}
      catch{setNotice("Press and hold the link to copy.");}
    }}>Copy @{name} link</button><small role="status">{notice}</small></>;
}
export function Panel({role,creator,ticket}:{role:Role;creator?:string;ticket?:string}){
  const [report,setReport]=useState<Report>();
  const [codes,setCodes]=useState<Record<string,string>>();
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const [quantity,setQuantity]=useState("25");
  async function send(action:string,id?:string){
    if(busy)return;
    setBusy(true);setNotice("");
    try{
      const res=await fetch("/api/simulation",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({action,id,previous:action==="retry-refund"?String(report?.orders.find(row=>row.id===id)?.attempt):undefined,version:report?.version,quantity:Number(quantity),creator,ticket})});
      if(!res.ok){
        const error=await res.json().catch(()=>({}));
        if(error.error==="limit"){setNotice("This private rehearsal reached its test limit. Contact Studio.");return;}
        setNotice(action==="visit"?"This test link expired or the batch is closed. Reopen the creator link.":"Couldn’t confirm this change. Refresh and check the latest status.");return;}
      const data=await res.json();
      if(action==="visit"){location.replace("/prosper/saffron-table/biryani");return;}
      if(id==="codes"){setCodes(data);return;}
      setReport(data);
      if(data.quantity)setQuantity(String(data.quantity));
    }catch{setNotice("Connection interrupted. Refresh to check the result.");}
    finally{setBusy(false);}
  }
  const refresh=()=>void send("report",role);
  useEffect(()=>{if(role!=="customer")refresh();},[]);
  const b=report;
  const button=(text:string,action:string,id?:string)=> <button className={css.primary}
    disabled={busy} onClick={()=>void send(action,id)}>{text}</button>;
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
        {b.active?<Share name={role}/>:<p>No open batch</p>}
        <h2>My test earnings</h2>
        {b.earnings.length===0&&<p>No attributed purchases yet.</p>}
        {b.earnings.map((e,i)=><p key={i}>{money(e.amount)} · {e.state}</p>)}
      </>}
      {b&&(role==="studio"||role==="restaurant")&&<>
        <p>{b.quantity?b.quantity+" trays · 4 per test number · Pickup for 24 hours from publication":"No batch yet"}</p>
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
            <Share name={name}/>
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
            <p>{o.failed?"Refund failed · Check Stripe test mode":o.refunding?"Refund pending":o.refund?"Refunded":o.used?"Picked up":"Awaiting pickup"}</p>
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
