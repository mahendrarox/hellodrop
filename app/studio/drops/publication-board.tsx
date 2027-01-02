"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {closeTime} from "../../../lib/drops/setup";
import type {ReviewRole,ReviewRow} from "../../../lib/drops/publication";
import styles from "./publication.module.css";

const central=new Intl.DateTimeFormat("en-US",{timeZone:"America/Chicago",month:"short",day:"numeric",
  year:"numeric",hour:"numeric",minute:"2-digit",timeZoneName:"short"});
const customer="https://staging-site.hellodrop.ai";
const labels={submit:"Send for restaurant approval",approve:"Approve this version",publish:"Publish this Drop",stop:"Stop sales"};
type Action=keyof typeof labels;

export function PublicationBoard({role,onPublished}:{role:ReviewRole;onPublished?:(ids:Set<string>)=>void}){
  const [rows,setRows]=useState<ReviewRow[]>();
  const [error,fail]=useState("");
  const [busy,setBusy]=useState(false);
  const active=useRef(false),serial=useRef(0);
  const api="/api/publish-drop?role="+role;
  const load=useCallback(async()=>{
    if(active.current)return;
    const n=++serial.current;
    try{
      const response=await fetch(api,{cache:"no-store"});
      if(!response.ok)throw Error();
      const list=await response.json();
      if(!Array.isArray(list))throw Error();
      if(serial.current===n){
        setRows(list);fail("");
        onPublished?.(new Set(list.filter((r:ReviewRow)=>r.remaining!=null).map((r:ReviewRow)=>r.id)));
      }
    }catch{if(serial.current===n){setRows(undefined);fail("Couldn’t refresh the list. Check your sign-in and retry.");}}
  },[api,onPublished]);
  useEffect(()=>{
    void load();
    const timer=setInterval(load,20000);
    window.addEventListener("focus",load);
    return ()=>{serial.current++;clearInterval(timer);window.removeEventListener("focus",load);};
  },[load]);
  async function decide({id,version}:ReviewRow,action:Action){
    if(active.current)return;
    active.current=true;serial.current++;setBusy(true);fail("");
    try{
      const result=await fetch(api,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id,version,action})});
      if(!result.ok)throw Error();
      active.current=false;
      await load();
    }catch{
      setRows(undefined);
      fail("Couldn’t confirm this change. Refresh and check the latest version before trying again.");
    }finally{active.current=false;setBusy(false);}
  }
  useEffect(()=>{
    if(!rows||!location.hash.startsWith("#review-"))return;
    const selected=document.getElementById(location.hash.slice(1));
    if(selected){
      selected.querySelector("details")?.setAttribute("open","");
      selected.scrollIntoView({block:"start"});
      history.replaceState(null,"",location.pathname+location.search);
    }
  },[rows]);
  const owner=role==="restaurant";
  return <section className={styles.board} aria-label="Drop approvals">
    <h2>{owner?"Submitted Drops":"Review and publish"}</h2>
    {!owner&&<p><a href={customer+"/pickup/approvals"}>Restaurant test sign-in</a></p>}
    <button disabled={busy} onClick={()=>void load()}>Refresh</button>
    {error?<p role="alert">⚠ {error}</p>:!rows?<p>Loading Drops…</p>:!rows.length?<p>{owner?"No Drops waiting for review.":"Complete and save a Drop to preview it here."}</p>:null}
    {rows?.map(row=>{
      const {id,version,terms:d,status,remaining,link}=row;
      const deadline=closeTime(d);
      const asset=(kind:"poster"|"video")=>owner?api+"&id="+id+"&version="+version+"&media="+kind:
        "/api/studio-drafts?media="+encodeURIComponent(d[kind]);
      const action:Action|undefined=owner?(status==="In review"?"approve":undefined):
        status==="Draft"?"submit":status==="Approved"?"publish":undefined;
      const stop=!owner&&["Open","Scheduled","All claimed"].includes(status);
      return <article id={"review-"+id} key={id+":"+version}>
        <p className={styles.line}>{d.restaurant} · {d.city} · Version {version}</p>
        <h3>{d.name}</h3>
        <p role="status">{status}{remaining!=null&&" · "+remaining+" "+(remaining===1?d.unit:d.plural)+" left"}</p>
        {link&&<p><a href={link}>Open customer page</a><br/>
          <a href={"/studio/pilot?drop="+id+":"+version}>Orders and refunds</a></p>}
        {stop&&<button disabled={busy} onClick={()=>{
          if(window.confirm("Are you sure? Stop sales for "+d.name+" (version "+version+")? This cannot be undone. Existing orders and passes stay valid."))
            void decide(row,"stop");
        }}>{labels.stop}</button>}
        <details>
          <summary>Preview saved version {version}</summary>
          {d.video?<video playsInline controls preload="none" poster={asset("poster")} src={asset("video")}/>:
            <img loading="lazy" alt={d.name} src={asset("poster")}/>}
          {d.occasion&&<strong>{d.occasion}</strong>}
          {d.story?.trim()&&<p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>The story · {d.story}</p>}
          <p>{d.contents} · Feeds {d.feeds} · {d.cuisine||"All cuisines"}</p>
          <p>Allergens · {d.contains.join(", ")}</p>
          <p>${d.price} per {d.unit} · {d.tax}% tax {d.mode} · Remitted by {d.remitter}</p>
          <p>{d.stock} {d.plural} · Limit {d.limit} per phone</p>
          <p>Central time · Opens {d.opens.replace("T"," ")} · Closes {deadline===null?"time unavailable":central.format(deadline)}</p>
          <p>{d.format==="dine_in"?"Dine in":"Pickup"} {d.date} · {d.start}–{d.end} · {d.address}, {d.city} · {d.phone}</p>
          <p>Prep {d.prep} minutes · Commission {d.commission}% · Fee {d.feeMode} {d.fee} · Refund fees paid by {d.refundStripe}</p>
          {!owner&&<p>New customer pay · {d.newPay} {d.newRate}<br/>Returning customer pay · {d.returningPay} {d.returningRate}</p>}
          {action&&<><p>Confirm the details and permission to use this exact media. Changes need a new approval.</p>
            <button disabled={busy||deadline===null} onClick={()=>void decide(row,action)}>{labels[action]}</button></>}
        </details>
      </article>;
    })}
  </section>;
}
