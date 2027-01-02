"use client";
import {PassQr} from "../../../pass-qr";
import {useEffect,useRef,useState} from "react";
import QRCode from "qrcode";
import type {Saved} from "../../../../lib/drops/studio-db";
import {priceFor,instant} from "../../../../lib/drops/setup";
import {validTrial,readPractice} from "../../../../lib/drops/studio-trial";
import {guests,seatingLine,serving} from "../../../../lib/drops/dine-in";
import {pickupSlotText} from "../../../../lib/feed/face";
import {SheetFrame} from "../../../p1a-preview/sheets";
import {Customer} from "./customer";
import {CheckoutSummary,CheckoutQuantity,CheckoutForm} from "../../../p1a-preview/checkout-summary";
import {PickupPass} from "../../../p1a-preview/reservation";
import {api} from "./use-draft";
import s from "./setup.module.css";

type Pass={quantity:number;code:string;serial:string;used:boolean};
type Step="claim"|"confirm"|"pass"|"pickup"|"handover";
const dollars=(cents:number)=>"$"+(cents/100).toFixed(2);

// This is a single-tab simulation. Only read the existing protected draft.
// No buyer session, inventory hold, publication, provider or scanner endpoint.
async function current(id:string,revision:number){
  return readPractice<Saved>(
    ()=>fetch(api+"?id="+encodeURIComponent(id),{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(8000)}),
    row=>row?.id===id&&row.revision===revision&&validTrial(row,Date.now())
  );
}

export function Trial({id,revision,practice=false}:{id:string;revision:number;practice?:boolean}){
  const [saved,load]=useState<Saved>();
  const [failed,fail]=useState(false);
  const [retrying,retry]=useState(false);
  const edit="/studio/drops/setup?draft="+encodeURIComponent(id);
  useEffect(()=>{
    let live=true,checking=false;
    async function refresh(){
      if(!live||checking)return;
      checking=true;
      try{
        const result=await current(id,revision);
        if(!live)return;
        if(result.state==="ok"){load(result.row);retry(false);}
        else if(practice&&result.state==="retry")retry(true);
        else fail(true);
      }
      finally{checking=false;}
    }
    void refresh();
    const timer=practice?setInterval(refresh,2000):undefined;
    function visible(){if(!document.hidden)void refresh();}
    if(practice){
      window.addEventListener("focus",refresh);
      document.addEventListener("visibilitychange",visible);
    }
    return ()=>{
      live=false;
      if(timer!==undefined)clearInterval(timer);
      window.removeEventListener("focus",refresh);
      document.removeEventListener("visibilitychange",visible);
    };
  },[id,revision,practice]);
  if(failed||!saved)return <div className={s.screen}><main>
    <h1>Private test · v{revision}</h1>
    {failed?<><p role="alert">This version changed, closed or could not be verified.</p>
      <a href={edit}>Return to Studio</a></>:<p role="status">{retrying?"Reconnecting to Studio…":"Opening your saved Drop…"}</p>}
  </main></div>;
  return <Exercise key={id+":"+revision} saved={saved} practice={practice} back={()=>location.assign(edit)} retrying={retrying} stop={temporary=>temporary&&practice?retry(true):fail(true)}/>;
}

function Exercise({saved,back,stop,practice,retrying}:{saved:Saved;back:()=>void;retrying:boolean;stop:(temporary:boolean)=>void;practice:boolean}){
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
  const [pending,wait]=useState(false);
  const busy=pending||retrying;
  const [qr,image]=useState("");
  const lock=useRef(false);
  const qty=pass?.quantity??quantity;
  const q=priceFor(d,qty)!;
  const words=serving(d.format==="dine_in");
  const when=words.window+" "+pickupSlotText(instant(d.date,d.start)!,instant(d.date,d.end)!,"America/Chicago");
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
    if(lock.current||pass||retrying)return;
    lock.current=true;wait(true);
    try{
      const result=await current(id,revision);
      if(result.state!=="ok"){stop(result.state==="retry");return;}
      const code=String(crypto.getRandomValues(new Uint16Array(1))[0]%10000).padStart(4,"0");
      store({quantity,code,serial:crypto.randomUUID(),used:false});
      set("pass");
    }catch{stop(false);}
    finally{lock.current=false;wait(false);}
  }
  // Revalidate on each hosted practice transition that changes the local pass.
  // No mutation endpoint is called, including on redemption and reset.
  async function checked(action:()=>void){
    if(lock.current||retrying)return;
    if(!practice){action();return;}
    lock.current=true;wait(true);
    try{
      const result=await current(id,revision);
      if(result.state!=="ok"){stop(result.state==="retry");return;}
      lock.current=false;
      action();
    }catch{stop(false);}
    finally{lock.current=false;wait(false);}
  }
  function check(){
    void checked(()=>{
      if(!pass||entry!==pass.code)warn("Code doesn’t match this test pass.");
      else if(pass.used)warn(words.done+". "+words.refuse);
      else show("handover");
    });
  }
  const sheet=step&&<SheetFrame kind="checkout" onClose={()=>show()}>
    <div key={step} className="p1b-details">
      <b>{practice?"Practice. No real charge or food.":"Studio test · v"+revision+" · No real charge or food"}</b>
      {retrying&&<p role="status">Reconnecting to Studio. Your practice pass is unchanged.</p>}
      {d.format==="dine_in"&&<p>{guests(qty*Number(d.feeds))}. {seatingLine}</p>}
      {pass&&step==="pass"?<>
        {practice?<PickupPass practice receipt={{code:pass.serial,units:qty,qr,pickupCode:pass.code,used:pass.used?"practice":null,name:d.name,seller:d.restaurant,address:d.address,contents:d.contents,total:q.total,feeds:qty*Number(d.feeds),dineIn:d.format==="dine_in"}} offer={{name:d.name,seller:d.restaurant,address:d.address,cents:Number(d.price)*100,dineIn:d.format==="dine_in",zone:"America/Chicago",pickupStart:new Date(instant(d.date,d.start)!).toISOString(),pickupEnd:new Date(instant(d.date,d.end)!).toISOString(),details:{address:d.address,contents:d.contents.split("\n")}}}/>:<section className="customer-pass">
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
        </section>}
        <button className="p1b-action trial-cta" onClick={()=>show("pickup")}>{words.type==="dine_in"?(pass.used?"Try the pass again":"Simulate arrival"):pass.used?"Try pickup again":"Simulate pickup"}</button>
        {!practice&&qr&&!pass.used&&<div className="customer-pass-backup"><PassQr src={qr} size={152} alt="Studio test QR code"/>
          <small>Studio only · Use the four digits on this phone.</small></div>}
        <button className="p1b-small" disabled={busy} onClick={()=>void checked(()=>{show("claim");store(null);choose(1);})}>Reset my test order</button>
      </>:<>
        {practice&&step==="claim"?<CheckoutForm practice sticky busy={busy} saving={pending}
          summary={<CheckoutSummary name={d.name} poster={"/api/studio-drafts?media="+encodeURIComponent(d.poster)} feeds={Number(d.feeds)} stock={d.stock+" left · "+(Number(d.stock)-qty)+" after your order"}>
              <p className="checkout-seller">{d.restaurant} · {d.city}</p>
              <CheckoutQuantity count={qty} max={Math.min(Number(d.limit),Number(d.stock))} disabled={busy} onChange={choose}/>
            </CheckoutSummary>}
          fulfillment={<div className="checkout-fulfillment"><div className="checkout-location"><div><strong>{when}</strong><p>{d.address}</p></div></div></div>}
          phoneHelp={<small id="fictional">Practice number only. No texts will be sent.</small>}
          total={dollars(q.total)} tax={d.mode==="added"?"Includes "+dollars(q.tax)+" tax":"Tax included"}
          notice="Test order only. No payment will be collected." button={"Pay "+dollars(q.total)}
          onPay={()=>void checked(()=>show("confirm"))}>
          <p>{d.contents}</p><small>Allergens · {d.contains.join(", ")}</small>
          <small>{qty} × {d.name} · Tax {dollars(q.tax)}</small>
        </CheckoutForm>:<><h2 className="p1b-title">{d.name}</h2><b>{d.restaurant} · {when}</b></>}
        {!practice&&step==="claim"&&<>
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
        {practice&&step==="claim"?null:step==="pickup"?<>
          <label>Enter your four-digit test code
            <input inputMode="numeric" autoComplete="off" maxLength={4} value={entry}
              style={{display:"block",fontSize:24,padding:12,width:"100%",boxSizing:"border-box"}}
              onChange={e=>{type(e.target.value.replace(/\D/g,""));warn("");}}/></label>
          <button className="p1b-action trial-cta" disabled={busy||entry.length!==4} onClick={check}>Check code</button>
          <button className="p1b-small" onClick={()=>show("pass")}>Back to pass</button>
        </>:<>
          <dl className="p1b-rows">
            <div><dt>{qty} {qty===1?d.unit:d.plural} before tax</dt><dd>{dollars(q.food)}</dd></div>
            <div><dt>Tax {d.mode==="included"?"(included)":""}</dt><dd>{dollars(q.tax)}</dd></div>
            <div><dt>Total</dt><dd>{dollars(q.total)}</dd></div>
          </dl>
          {step==="claim"&&<div><button className="p1b-action trial-cta" disabled={busy} onClick={()=>void checked(()=>show("confirm"))}>Pay {dollars(q.total)}</button></div>}
          {step==="confirm"&&<button className="p1b-action trial-cta" disabled={busy} onClick={confirm}>
            {busy?"Checking version…":"Confirm test payment · "+dollars(q.total)}</button>}
          {step==="handover"&&pass&&!pass.used&&<>
            <b>Code matched · Paid</b>
            <button className="p1b-action trial-cta" disabled={busy} onClick={()=>void checked(()=>{show("pass");store({...pass,used:true});})}>{words.action}</button>
            <button className="p1b-small" onClick={()=>show("pass")}>Cancel</button>
          </>}
        </>}
      </>}
      {error&&<p role="alert">{error}</p>}
    </div>
  </SheetFrame>;
  return <>{retrying&&!step&&<p role="status" style={{position:"fixed",top:12,left:12,zIndex:9999,background:"white",color:"black"}}>Reconnecting to Studio…</p>}<Customer saved={saved} back={back}
    trial={{sheet,visible:!!step,paid:pass?.quantity??0,practice,open:()=>void checked(()=>show(pass?"pass":"claim"))}}/></>;
}
