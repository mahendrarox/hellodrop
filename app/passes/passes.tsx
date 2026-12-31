"use client";
import {PassQr} from "../pass-qr";
import {useEffect,useState} from "react";
import {LogoLockup} from "../logo-lockup";
import css from "../rehearsal/journey.module.css";
type Pass={code:string;units:number;qr:string;until:number};
export function MyPasses(){
  const [orders,setOrders]=useState<Pass[]>();
  const [sent,setSent]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  async function send(action:string,input?:FormData){
    setBusy(true);setError("");
    try{
      const r=await fetch("/api/verify-pilot",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({action,phone:input?.get("phone"),code:input?.get("code"),consent:input?.has("consent")})});
      if(!r.ok){setOrders(undefined);if(input)throw Error();return;}
      const result=await r.json();
      if(result.step==="check")setSent(true);
      else if(result.step==="list")await send("list");
      else setOrders(result.orders);
    }catch{setOrders(undefined);setError("Couldn’t verify access. Check the details or try again later.");}
    finally{setBusy(false);}
  }
  useEffect(()=>{void send("list");const refresh=()=>void send("list");
    window.addEventListener("pageshow",refresh);return ()=>window.removeEventListener("pageshow",refresh);},[]);
  return <main className={css.page}><div className={css.wrap}>
    <header><LogoLockup size={74}/><h1>My test passes</h1></header>
    <section className={css.body}>
      {orders?<>
        {!orders.length&&<p>No active pickup passes.</p>}
        {orders.map(o=><div key={o.code}>
          <h2>Saffron Table · Prosper</h2>
          <p>Already paid · {o.units} × Biryani Family Tray</p>
          <p>Restaurant pickup until {new Date(o.until).toLocaleString("en-US",{timeZone:"America/Chicago"})} CT</p>
          <PassQr alt="Pickup QR code" src={o.qr} size={240}/><p>Pass code {o.code}</p>
        </div>)}
        <button disabled={busy} onClick={()=>void send("list")}>Refresh passes</button>
      </>:<form style={{display:"block"}} onSubmit={e=>{e.preventDefault();void send(sent?"check":"start",new FormData(e.currentTarget));}}>
        {sent?<label>Text verification code<input name="code" inputMode="numeric" autoComplete="one-time-code" required/></label>:
          <><label>Enrolled test phone<input name="phone" type="tel" placeholder="+1…" required autoComplete="tel"/></label>
          <label><input type="checkbox" style={{width:22,verticalAlign:"middle"}} required name="consent"/> Send one HelloDrop sign-in code by text. Message and data rates may apply.</label></>}
        <button className={css.primary} disabled={busy}>{sent?"Verify code":"Text my code"}</button>
        {sent&&<button type="button" disabled={busy} onClick={()=>setSent(false)}>Start over</button>}
      </form>}
      {error&&<p role="alert">{error}</p>}
      <a href="/access">Sign out of staging</a>
    </section>
  </div></main>;
}
