"use client";
import {useEffect,useState} from "react";
import type {Saved} from "../../../../lib/drops/studio-db";
import s from "./setup.module.css";

type State={sent:boolean;confirmed:boolean;published:boolean;outbox:{revision:number;body:string}[]};
const api="/api/local-drops?role=studio";
export function Approval({saved,valid}:{saved:Saved;valid:boolean}){
  const {id,revision}=saved;
  const [status,set]=useState<State>();
  const [message,say]=useState("");
  const [pending,busy]=useState(false);
  const [version,reload]=useState(0);
  const [code,enter]=useState("");
  useEffect(()=>{
    let live=true;
    fetch(api+"&id="+id+"&revision="+revision,{cache:"no-store"}).then(async res=>{
      const state=await res.json();
      if(!live)return;
      if(!res.ok){set(undefined);say("Check the assigned restaurant and reload the latest version.");return;}
      set(state);
    }).catch(()=>{if(live)say("Could not verify approvals. Refresh to retry.");});
    return ()=>{live=false;};
  },[id,revision,version]);
  async function act(action:"submit"|"publish"){
    busy(true);say("");
    try{
      const res=await fetch(api,{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({id,revision,action,code:action==="publish"?code:undefined})});
      if(!res.ok){
        say(res.status===403?"Check the founder code and your Studio sign-in.":res.status===422?
          "Finish all sections and check the claim cutoff.":"Check the latest version and restaurant confirmation.");
      }else{set(undefined);reload(v=>v+1);}
    }catch{say("Could not verify the decision. Refresh to retry.");}
    finally{enter("");busy(false);}
  }
  return <div className={s.split}>
    <b>Local approvals · v{revision}</b>
    <p><strong>{saved.draft.occasion?.trim()||"No occasion line"}</strong> · {saved.draft.name}</p>
    {status?.outbox.filter(item=>item.revision===revision).map(item=>
      <div key={item.revision}><b>New-Drop text · Preview only</b><p data-testid="approved-text">{item.body}</p></div>)}
    {status?.published?<p>Published locally · Both approvals recorded</p>:status?.confirmed?<form onSubmit={e=>{e.preventDefault();void act("publish");}}>
      <p>Restaurant confirmed v{revision}. Publishing shows this version in the local feed during its claim window.</p>
      <label>Founder code<input type="password" autoComplete="off" maxLength={100} value={code} onChange={e=>enter(e.target.value)}/></label>
      <button disabled={pending||!valid||!code} className={s.preview}>Approve and publish v{revision}</button>
    </form>:status?.sent?<p>Waiting for restaurant confirmation of v{revision}</p>:
      <button disabled={!status||pending||!valid} className={s.preview} onClick={()=>act("submit")}>Send to restaurant</button>}
    <button disabled={pending} onClick={()=>{say("");reload(v=>v+1);}}>Refresh approvals</button>
    {message&&<p role="alert">{message}</p>}
    <p>Local only. A saved change removes this version from the feed and resets both approvals. No message is sent.</p>
  </div>;
}
