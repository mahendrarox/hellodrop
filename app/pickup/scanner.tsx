"use client";
import {pickupSlotText} from "../../lib/feed/face";
import {LogoIcon} from "../logo-icon";
import {guests,seatingLine,serving} from "../../lib/drops/dine-in";
import {brandRed} from "../../lib/brand";

import {useEffect,useRef,useState} from "react";
import {LogoLockup} from "../logo-lockup";
import jsQR from "jsqr";
import css from "../rehearsal/journey.module.css";

async function send(input:Record<string,string|boolean>,studio=false){
  const response=await fetch(studio?"/api/simulation?run=studio":"/api/simulation",{method:"POST",cache:"no-store",
    signal:AbortSignal.timeout(15000),headers:{"Content-Type":"application/json"},body:JSON.stringify(input)});
  const data=await response.json();
  if(!response.ok&&!data.error)throw Error();
  return data;
}
function time(value:string){
  return new Date(value).toLocaleString("en-US",{timeZone:"America/Chicago"})+" CT";
}
export function Scanner(){
  const [access,setAccess]=useState("Checking staff access…");
  const [code,setCode]=useState("");
  const [order,setOrder]=useState<{units:number;total:number;code:string}>();
  const [message,setMessage]=useState("");
  const [success,setSuccess]=useState(false);
  const [busy,setBusy]=useState(false);
  const [camera,setCamera]=useState(false);
  const video=useRef<HTMLVideoElement>(null);
  const locked=useRef(false);
  const started=useRef(false);
  useEffect(()=>{
    if(started.current)return;
    started.current=true;
    const ticket=location.hash.slice(1);
    history.replaceState(history.state,"",location.pathname);
    send({action:"staff",ticket}).then(data=>setAccess(data.staff?"":"Open the private staff link to sign in."))
      .catch(()=>setAccess("Couldn’t verify staff access. Reopen the staff link."));
  },[]);

  async function submit(value:string,action:"check"|"redeem"){
    if(locked.current)return;
    locked.current=true;
    setBusy(true);setCamera(false);setSuccess(false);setMessage("");setOrder(undefined);
    const code=value.trim().toUpperCase();
    setCode(code);
    try{
      const data=await send({action,code});
      if(data.error==="staff")setAccess("Session ended. Reload to sign in.");
      else if(data.error==="used")setMessage("Already picked up · "+time(data.used)+". Do not hand out another order.");
      else if(data.error==="refunded")setMessage("Refunded pass. Do not hand out this order.");
      else if(data.error==="refunding")setMessage("Refund pending. Do not hand out this order.");
      else if(data.error==="rate")setMessage("Too many incorrect codes. Try again in a minute.");
      else if(data.error==="invalid"||data.error==="window")setMessage("No active pass for this code at Saffron Table.");
      else if(data.error||!data.units)throw Error();
      else if(action==="check")setOrder({units:data.units,total:data.total,code});
      else if(data.used){
        setSuccess(true);setCode("");
        setMessage("Pickup confirmed · "+data.units+" × Biryani Family Tray · "+time(data.used));
      }else throw Error();
    }catch{setMessage("Couldn’t verify pickup. Check the code again before handing over the order.");}
    finally{locked.current=false;setBusy(false);}
  }
  useEffect(()=>{
    if(!camera)return;
    let live=true,stream:MediaStream|undefined,timer:number|undefined;
    const stop=()=>{live=false;clearTimeout(timer);stream?.getTracks().forEach(t=>t.stop());};
    const hide=()=>{if(document.hidden){stop();setCamera(false);}};
    document.addEventListener("visibilitychange",hide);
    async function scan(){
      const player=video.current!;
      stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"}},audio:false});
      if(!live)return stop();
      player.srcObject=stream;
      await player.play();
      const view=document.createElement("canvas");
      const ctx=view.getContext("2d",{willReadFrequently:true})!;
      function read(){
        if(!live)return;
        if(player.readyState>=2&&player.videoWidth&&player.videoHeight){
          view.width=640;view.height=Math.max(1,Math.round(640*player.videoHeight/player.videoWidth));
          ctx.drawImage(player,0,0,view.width,view.height);
          const raw=jsQR(ctx.getImageData(0,0,view.width,view.height).data,view.width,view.height)?.data;
          if(raw&&/^HD1:[A-F0-9]{12}$/.test(raw)){
            stop();void submit(raw.slice(4),"check");return;
          }
        }
        timer=window.setTimeout(read,220);
      }
      read();
    }
    scan().catch(()=>{if(live){setMessage("Camera unavailable. Type the pass code below.");setCamera(false);}});
    return ()=>{stop();document.removeEventListener("visibilitychange",hide);};
  },[camera]);
  if(access)return <p role="status">{access}</p>;
  return <>
    {message&&<p role={success?"status":"alert"} style={{color:success?"#157057":brandRed}}>{message}</p>}
    {order?<div>
      <h2>{order.units} × Biryani Family Tray</h2>
      <p>Pass {order.code} · ${(order.total/100).toFixed(2)}</p>
      <button className={css.primary} onClick={()=>void submit(order.code,"redeem")}>Confirm pickup</button>
      <button onClick={()=>{setOrder(undefined);setCode("");}}>Cancel</button>
    </div>:<>
      {camera&&<video ref={video} muted playsInline autoPlay style={{width:"100%",maxHeight:"42svh"}}/>}
      <button className={css.primary} disabled={busy} onClick={()=>{setMessage("");setCamera(!camera);}}>
        {camera?"Stop camera":"Scan QR code"}
      </button>
      <label>Pass code<input value={code} autoComplete="off" autoCapitalize="characters" maxLength={12}
        disabled={busy||camera} onChange={e=>{setMessage("");setCode(e.target.value);}}/></label>
      <button disabled={busy||camera||!code.trim()} onClick={()=>void submit(code,"check")}>{busy?"Checking…":"Check pass"}</button>
    </>}
  </>;
}

type StaffResult={dineIn?:boolean;feeds?:number;version?:string;name?:string;id:string;selection:string;units:number;total:number;lastFour:string;pickupStart:string;pickupEnd:string;pickupCode?:string};
const lookupErrors:Record<string,string>={
  access:"Session ended. Reload to sign in.",invalid:"No matching active pass at this restaurant.",
  rate:"Too many incorrect attempts. Try again in a minute.",window:"Outside the pickup window.",
  refunded:"Refunded pass. Do not hand over.",refunding:"Refund pending. Do not hand over.",
  ambiguous:"More than one match. Look up the order by phone.",cancelled:"Cancelled Drop. Do not hand over.",selection:"Order lookup expired or invalid. Look up the order again before handing over."
};
export function PickupRuns({custom,unavailable=false}:{custom?:{name:string;restaurant:string;city:string;dineIn?:boolean};unavailable?:boolean}){
  const [studio,choose]=useState(!unavailable);
  const active=studio?custom:undefined;
  return <>
    <header><LogoLockup size={74}/><h1>{active?.restaurant??"Saffron Table"}</h1></header>
    <section className={css.body}>
    <h2>{active?.dineIn?"Dine-in guests":"Restaurant pickup"}</h2>
    <p>Simulated orders only · {active?.city??"Prosper"}</p>
    {unavailable&&<p role="alert">Studio Drop unavailable. Only the original demo is open. Do not use it for Studio orders.</p>}
    <label>Drop
      <select style={{display:"block",fontSize:17,padding:12,width:"100%",marginBottom:12}} value={studio?"studio":"original"} onChange={e=>choose(e.target.value==="studio")}>
        {!unavailable&&<option value="studio">{custom?.name??"Biryani Test Tray"}</option>}
        <option value="original">Biryani Family Tray</option>
      </select>
    </label>
    <RehearsalScanner key={String(studio)} studio={studio} dish={active?.name} dineIn={active?.dineIn}/>
    </section>
  </>;
}
export function RehearsalScanner({studio=false,dish,version,dineIn=false}:{dineIn?:boolean;studio?:boolean;dish?:string;version?:string}){
  const title=dish??(studio?"Biryani Test Tray":"Biryani Family Tray");
  const request=(input:Record<string,string|boolean>)=>send(version?{version,...input}:input,studio);
  const [orders,setOrders]=useState<{name?:string;units:number;reference:string}[]>([]);
  const [method,setMethod]=useState<"code"|"scan"|"phone">("code");
  const [kitchenSms,setKitchenSms]=useState<string>();
  const [pending,setPending]=useState<number>();
  const [code,setCode]=useState("");
  const [phone,setPhone]=useState("");
  const [legacy,setLegacy]=useState("");
  const [access,setAccess]=useState("Checking staff access…");
  const [simulate,setSimulate]=useState(false);
  const [rows,setRows]=useState<StaffResult[]>([]);
  const [choice,setChoice]=useState<StaffResult>();
  const [message,setMessage]=useState("");
  const [success,setSuccess]=useState(false);
  const [busy,setBusy]=useState(false);
  const [camera,setCamera]=useState(false);
  const lock=useRef(false),video=useRef<HTMLVideoElement>(null);
  useEffect(()=>{
    let active=true,checking=false;
    const sync=async()=>{
      if(checking||document.hidden)return;
      checking=true;
      try{
        const data=await request({action:"staff"});
        if(active){setKitchenSms(data.staff&&studio?data.kitchenSms:undefined);setAccess(data.staff?"":"Reopen the private staff link.");setPending(Number.isInteger(data.pendingCount)?data.pendingCount:undefined);setOrders(data.pending??[]);}
      }catch{if(active){setKitchenSms(undefined);setAccess("Couldn’t verify staff access. Reload to try again.");}}
      finally{checking=false;}
    };
    void sync();const interval=setInterval(()=>void sync(),15000);
    return ()=>{active=false;clearInterval(interval);};
  },[studio]);
  const clear=()=>{setRows([]);setChoice(undefined);setMessage("");setSuccess(false);setCode("");setPhone("");setLegacy("");setCamera(false);};
  function error(data:{error?:string;used?:string}){
    if(data.error==="used"&&data.used)return serving(dineIn).done+" · "+time(data.used)+". "+serving(dineIn).refuse;
    if(dineIn&&data.error==="window")return "Outside the dine-in hours for this pass.";
    return lookupErrors[data.error??""]??(dineIn?"Couldn’t confirm this pass. Check it again.":"Couldn’t confirm pickup. Check the pass again.");
  }
  async function lookup(kind:"code"|"scan"|"legacy"|"phone",value:string){
    if(lock.current)return;
    lock.current=true;setBusy(true);setCamera(false);setRows([]);setChoice(undefined);setSuccess(false);setMessage("");
    try{
      const data=await request({action:"check",method:kind,...(kind==="phone"?{phone:value}:{code:value}),simulatePickup:simulate});
      if(data.error)setMessage(error(data));
      else if(Array.isArray(data.matches)&&data.matches.length){setRows(data.matches);if(data.matches.length===1)setChoice(data.matches[0]);}
      else if(data.selection&&data.id)setChoice(data);
      else throw Error();
    }catch{setMessage(dineIn?"Couldn’t verify this pass. Check again before seating guests.":"Couldn’t verify pickup. Check again before handing over.");}
    finally{lock.current=false;setBusy(false);}
  }
  async function handover(){
    if(!choice||lock.current)return;
    lock.current=true;setBusy(true);setMessage("");
    try{
      const data=await request({action:"redeem",...(choice.version?{version:choice.version}:{}),id:choice.id,selection:choice.selection,method,simulatePickup:simulate});
      if(data.error)setMessage(error(data));
      else if(data.used){setSuccess(true);setMessage(serving(choice.dineIn).ready+" · "+data.units+" × "+(data.name??title)+" · "+time(data.used));setPending(undefined);void request({action:"staff"}).then(s=>{if(Number.isInteger(s.pendingCount))setPending(s.pendingCount);setOrders(s.pending??[]);}).catch(()=>{});}
      else throw Error();
    }catch{setMessage(choice.dineIn?"Couldn’t confirm seating. Look up the pass again.":"Couldn’t confirm handover. Look up the order again before handing it over.");}
    finally{
      lock.current=false;setBusy(false);setChoice(undefined);setRows([]);setCode("");setPhone("");setLegacy("");
    }
  }
  useEffect(()=>{
    if(!camera)return;
    let active=true,stream:MediaStream|undefined,timer:number|undefined;
    const stop=()=>{active=false;clearTimeout(timer);stream?.getTracks().forEach(t=>t.stop());};
    const hide=()=>{if(document.hidden){stop();setCamera(false);}};
    document.addEventListener("visibilitychange",hide);
    async function scan(){
      stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"}},audio:false});
      if(!active)return stop();
      const player=video.current!;
      player.srcObject=stream;await player.play();
      const canvas=document.createElement("canvas"),ctx=canvas.getContext("2d",{willReadFrequently:true})!;
      function read(){
        if(!active)return;
        if(player.readyState>=2&&player.videoWidth&&player.videoHeight){
          canvas.width=640;canvas.height=Math.max(1,Math.round(640*player.videoHeight/player.videoWidth));
          ctx.drawImage(player,0,0,canvas.width,canvas.height);
          const raw=jsQR(ctx.getImageData(0,0,canvas.width,canvas.height).data,canvas.width,canvas.height)?.data;
          if(raw){stop();void lookup("scan",raw.startsWith("HD1:")?raw.slice(4):"");return;}
        }
        timer=window.setTimeout(read,220);
      }
      read();
    }
    scan().catch(()=>{if(active){setCamera(false);setMessage("Camera unavailable. Use four-digit code or legacy pass code.");}});
    return ()=>{stop();document.removeEventListener("visibilitychange",hide);};
  },[camera,simulate]);
  if(access)return <p role="status">{access}</p>;
  return <div className={css.staffV2}>
    <div className={css.staffBar}><strong>{dineIn?"HelloDrop Dine-in":"HelloDrop Pickup"}</strong>{pending!==undefined&&<span>{pending} {dineIn?"to arrive":"to pick up"}</span>}</div>
    {studio&&kitchenSms&&<details>
      <summary><span style={{display:"inline-flex",alignItems:"center",gap:6}}><LogoIcon size={24}/>Kitchen text preview · Nothing sent</span></summary>
      <p data-testid="kitchen-text-preview">{kitchenSms}</p>
    </details>}
    {studio&&orders.length>0&&<section aria-label="Pending orders">{orders.map(o=>
      <p key={o.reference}>Order {o.reference} · {o.units} × {o.name??title}</p>)}</section>}
    <label className={css.simulatePickup}><input type="checkbox" checked={simulate} disabled={busy} onChange={e=>{clear();setSimulate(e.target.checked);}}/>{dineIn?"Simulate arrival":"Simulate pickup"} now (staging only)</label>
    {message&&<p role={success?"status":"alert"}>{message}</p>}
    {choice?<section className={css.staffOrder}><h2>{choice.units} × {choice.name??title}</h2>
      <p>Paid · Phone ending {choice.lastFour}</p><p>{pickupSlotText(Date.parse(choice.pickupStart),Date.parse(choice.pickupEnd),"America/Chicago")}</p>
      {choice.dineIn&&<><p><b>Dine in{choice.feeds?" · "+guests(choice.feeds):""}</b></p><p>{seatingLine}</p></>}
      {choice.pickupCode&&<p>{choice.dineIn?"Pass":"Pickup"} code: {choice.pickupCode}</p>}
      <button className={css.primary+" "+css.handOver} disabled={busy} onClick={()=>void handover()}>{serving(choice.dineIn).action}</button>
      <button disabled={busy} onClick={clear}>Cancel</button>
    </section>:rows.length>1?<><h3>Select the order</h3>{rows.map(row=><button key={row.id} onClick={()=>setChoice(row)}>{row.units} × {row.name??title} · {pickupSlotText(Date.parse(row.pickupStart),Date.parse(row.pickupEnd),"America/Chicago")} · {row.pickupCode??"Original pass"}</button>)}<button onClick={clear}>Cancel</button></>:<>
      <nav className={css.staffMethods} aria-label={dineIn?"Pass lookup":"Pickup lookup"}>
        {(["code","scan","phone"] as const).map(m=><button key={m} disabled={busy} aria-pressed={method===m} onClick={()=>{clear();setMethod(m);}}>{m==="code"?"Code":m==="scan"?"Scan":"Phone"}</button>)}
      </nav>
      {method==="code"?<>
        <h3>Enter the 4-digit code</h3>
        {version&&<p>Checks all Drops at this restaurant location.</p>}
        <output className={css.staffDigits} aria-label={dineIn?"Entered pass code":"Entered pickup code"}>{Array.from({length:4},(_,i)=><span key={i}>{code[i]??"–"}</span>)}</output>
        <div className={css.staffKeypad}>{["1","2","3","4","5","6","7","8","9","Clear","0","Delete"].map(n=><button key={n} disabled={busy} onClick={()=>{
          if(n==="Clear"){setCode("");setMessage("");return;}
          if(n==="Delete"){setCode(code.slice(0,-1));return;}
          const next=(code.length===4?n:code+n);
          setCode(next);setMessage("");if(next.length===4)void lookup("code",next);
        }}>{n}</button>)}</div>
      </>:method==="scan"?<>
        {camera&&<video ref={video} muted playsInline autoPlay style={{width:"100%",maxHeight:"42svh"}}/>}
        <button className={css.primary} disabled={busy} onClick={()=>setCamera(!camera)}>{camera?"Stop camera":"Scan QR code"}</button>
        <label>Original pass code<input value={legacy} maxLength={12} autoComplete="off" autoCapitalize="characters" disabled={busy||camera} onChange={e=>setLegacy(e.target.value.toUpperCase())}/></label>
        <button disabled={busy||camera||!legacy} onClick={()=>void lookup("legacy",legacy)}>Check original pass</button>
      </>:<>
        <label>Customer phone<input type="tel" inputMode="tel" autoComplete="off" value={phone} disabled={busy} onChange={e=>setPhone(e.target.value)}/></label>
        <button className={css.primary} disabled={busy||!phone} onClick={()=>void lookup("phone",phone)}>Find order</button>
      </>}
    </>}
  </div>;
}
