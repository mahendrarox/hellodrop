"use client";

import {useEffect,useRef,useState} from "react";
import jsQR from "jsqr";
import css from "../rehearsal/journey.module.css";

async function send(input:Record<string,string>){
  const response=await fetch("/api/simulation",{method:"POST",cache:"no-store",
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
    {message&&<p role={success?"status":"alert"} style={{color:success?"#157057":"#ac251a"}}>{message}</p>}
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
