"use client";
import {PassQr} from "../../../pass-qr";
import {useEffect,useRef,useState} from "react";
import QRCode from "qrcode";
import type {Saved} from "../../../../lib/drops/studio-db";
import {priceFor,instant} from "../../../../lib/drops/setup";
import {validTrial} from "../../../../lib/drops/studio-trial";
import {guests,seatingLine,serving} from "../../../../lib/drops/dine-in";
import {pickupSlotText} from "../../../../lib/feed/face";
import {SheetFrame} from "../../../p1a-preview/sheets";
import {Customer} from "./customer";
import {api} from "./use-draft";
import s from "./setup.module.css";

type Pass={quantity:number;code:string;serial:string;used:boolean};
type Step="claim"|"confirm"|"pass"|"pickup"|"handover";
const dollars=(cents:number)=>"$"+(cents/100).toFixed(2);

// This is a single-tab simulation. Only read the existing protected draft.
// No buyer session, inventory hold, publication, provider or scanner endpoint.
async function current(id:string,revision:number){
  const response=await fetch(api+"?id="+encodeURIComponent(id),{cache:"no-store",redirect:"error"});
  if(!response.ok)throw Error();
  const row:Saved=await response.json();
  if(row.id!==id||row.revision!==revision||!validTrial(row,Date.now()))throw Error();
  return row;
}

export function Trial({id,revision}:{id:string;revision:number}){
  const [saved,load]=useState<Saved>();
  const [failed,fail]=useState(false);
  const edit="/studio/drops/setup?draft="+encodeURIComponent(id);
  useEffect(()=>{
    let live=true;
    current(id,revision).then(row=>{if(live)load(row);}).catch(()=>{if(live)fail(true);});
    return ()=>{live=false;};
  },[id,revision]);
  if(failed||!saved)return <div className={s.screen}><main>
    <h1>Private test · v{revision}</h1>
    {failed?<><p role="alert">This version changed, closed or could not be verified.</p>
      <a href={edit}>Return to Studio</a></>:<p role="status">Opening your saved Drop…</p>}
  </main></div>;
  return <Exercise key={id+":"+revision} saved={saved} back={()=>location.assign(edit)} stop={()=>fail(true)}/>;
}

function Exercise({saved,back,stop}:{saved:Saved;back:()=>void;stop:()=>void}){
  const {id,revision,draft:d}=saved;
  const key="studio-test:"+id+":"+revision;
  const [pass,setPass]=useState<Pass|null>(()=>{
    try{
      const p=JSON.parse(sessionStorage.getItem(key)??"null");
      if(p&&priceFor(d,p.quantity)&&typeof p.code==="string"&&/^\d{4}$/.test(p.code)&&
        typeof p.serial==="string"&&/^[0-9a-f-]{36}$/.test(p.serial)&&typeof p.used==="boolean")return p;
    }catch{/* Private storage may be disabled. */}
    return null;
  });
  const [step,set]=useState<Step>();
  const [quantity,choose]=useState(1);
  const [entry,type]=useState("");
  const [error,warn]=useState("");
  const [busy,wait]=useState(false);
  const [qr,image]=useState("");
  const lock=useRef(false);
  const qty=pass?.quantity??quantity;
  const q=priceFor(d,qty)!;
  const words=serving(d.format==="dine_in");
  const when=words.window+" "+pickupSlotText(instant(d.date,d.start)!,instant(d.date,d.end)!,"America/Chicago")+" CT";
  useEffect(()=>{
    let live=true;
    image("");
    if(pass&&!pass.used)QRCode.toDataURL("STUDIO-TEST:"+pass.serial,{width:240,margin:4,errorCorrectionLevel:"H"})
      .then(src=>{if(live)image(src);}).catch(()=>{if(live)warn("Use the four-digit code instead.");});
    return ()=>{live=false;};
  },[pass]);
  function show(next?:Step){
    if(lock.current)return;
    type("");warn("");set(next);
  }
  function store(p:Pass|null){
    try{
      if(p)sessionStorage.setItem(key,JSON.stringify(p));
      else sessionStorage.removeItem(key);
    }catch{warn("Private storage unavailable. Keep this page open.");}
    setPass(p);
  }
  async function confirm(){
    if(lock.current||pass)return;
    lock.current=true;wait(true);
    try{
      await current(id,revision);
      const code=String(crypto.getRandomValues(new Uint16Array(1))[0]%10000).padStart(4,"0");
      store({quantity,code,serial:crypto.randomUUID(),used:false});
      set("pass");
    }catch{stop();}
    finally{lock.current=false;wait(false);}
  }
  function check(){
    if(!pass||entry!==pass.code)warn("Code doesn’t match this test pass.");
    else if(pass.used)warn(words.done+". "+words.refuse);
    else show("handover");
  }
  const sheet=step&&<SheetFrame kind="checkout" onClose={()=>show()}>
    <div key={step} className="p1b-details">
      <b>Studio test · v{revision} · No real charge or food</b>
      {d.format==="dine_in"&&<p>{guests(qty*Number(d.feeds))}. {seatingLine}</p>}
      {pass&&step==="pass"?<>
        <section className="customer-pass">
          <div className="customer-pass-code">
            <strong>{pass.used?words.used:"Paid · Test pass"}</strong>
            <h2>{d.name}</h2>
            {!pass.used&&<output aria-label={words.type==="dine_in"?"Pass code":"Pickup code"} data-testid="pickup-code">
              {[...pass.code].map((digit,i)=><span key={i}>{digit}</span>)}</output>}
          </div>
          <div className="customer-pass-body">
            <strong>{qty} × {d.name} · {dollars(q.total)}</strong>
            <span>{d.restaurant} · {when}</span><span>{d.address}, {d.city}</span>
            <span style={{whiteSpace:"pre-line"}}>{d.contents}</span>
          </div>
        </section>
        <button className="p1b-action trial-cta" onClick={()=>show("pickup")}>{words.type==="dine_in"?(pass.used?"Try the pass again":"Simulate arrival"):pass.used?"Try pickup again":"Simulate pickup"}</button>
        {qr&&!pass.used&&<div className="customer-pass-backup"><PassQr src={qr} size={152} alt="Studio test QR code"/>
          <small>Studio only · Use the four digits on this phone.</small></div>}
        <button className="p1b-small" onClick={()=>{show("claim");store(null);choose(1);}}>Reset my test order</button>
      </>:<>
        <h2 className="p1b-title">{d.name}</h2>
        <b>{d.restaurant} · {when}</b>
        {step==="claim"&&<>
          <span>{d.contents.split("\n").join(" · ")}</span>
          <span>Allergens · {d.contains.join(", ")}</span>
          <b>Quantity</b>
          <div style={{display:"flex",gap:8}}>
            {Array.from({length:+d.limit},(_,i)=><button key={i} className="p1b-small" aria-pressed={qty===i+1}
              style={{minWidth:48,minHeight:48,background:qty===i+1?"#161616":"white",color:qty===i+1?"white":"#161616"}}
              onClick={()=>choose(i+1)}>{i+1}</button>)}
          </div>
          <span>Test mobile number · 202-555-0100</span>
        </>}
        {step==="pickup"?<>
          <label>Enter your four-digit test code
            <input inputMode="numeric" autoComplete="off" maxLength={4} value={entry}
              style={{display:"block",fontSize:24,padding:12,width:"100%",boxSizing:"border-box"}}
              onChange={e=>{type(e.target.value.replace(/\D/g,""));warn("");}}/></label>
          <button className="p1b-action trial-cta" disabled={entry.length!==4} onClick={check}>Check code</button>
          <button className="p1b-small" onClick={()=>show("pass")}>Back to pass</button>
        </>:<>
          <dl className="p1b-rows">
            <div><dt>{qty} {qty===1?d.unit:d.plural} before tax</dt><dd>{dollars(q.food)}</dd></div>
            <div><dt>Tax {d.mode==="included"?"(included)":""}</dt><dd>{dollars(q.tax)}</dd></div>
            <div><dt>Total</dt><dd>{dollars(q.total)}</dd></div>
          </dl>
          {step==="claim"&&<button className="p1b-action trial-cta" onClick={()=>show("confirm")}>Pay {dollars(q.total)}</button>}
          {step==="confirm"&&<button className="p1b-action trial-cta" disabled={busy} onClick={confirm}>
            {busy?"Checking version…":"Confirm test payment · "+dollars(q.total)}</button>}
          {step==="handover"&&pass&&!pass.used&&<>
            <b>Code matched · Paid</b>
            <button className="p1b-action trial-cta" onClick={()=>{show("pass");store({...pass,used:true});}}>{words.action}</button>
            <button className="p1b-small" onClick={()=>show("pass")}>Cancel</button>
          </>}
        </>}
      </>}
      {error&&<p role="alert">{error}</p>}
    </div>
  </SheetFrame>;
  return <Customer saved={saved} back={back}
    trial={{sheet,visible:!!step,paid:pass?.quantity??0,open:()=>show(pass?"pass":"claim")}}/>;
}
