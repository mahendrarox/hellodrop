"use client";
import {useEffect,useRef,useState} from "react";
import {occasionError} from "../../../../lib/drops/occasion";
import {empty,type Draft} from "../../../../lib/drops/setup";
import type {Saved} from "../../../../lib/drops/studio-db";

export const api="/api/studio-drafts";
export const mediaUrl=(id:string)=>api+"?media="+id;
type State="invalid"|"loading"|"new"|"saving"|"saved"|"conflict"|"error";
export function useDraft(){
  const [draft,set]=useState(empty);
  const [state,status]=useState<State>("loading");
  const [saved,commit]=useState<Saved|null>(null);
  const session=useRef<Saved|null>(null);
  const pending=useRef<Draft|null>(null);
  const sending=useRef(false);
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const conflict=useRef(false);

  useEffect(()=>{
    let live=true;
    const id=new URL(location.href).searchParams.get("draft");
    if(id===null){
      session.current={id:crypto.randomUUID(),revision:0,draft:empty};
      status("new");
    }else{
      fetch(api+"?id="+encodeURIComponent(id),{cache:"no-store"}).then(async res=>{
        if(!res.ok)throw Error();
        const row:Saved=await res.json();
        if(!live)return;
        session.current=row;
        set(row.draft);
        commit(row);
        status("saved");
      }).catch(()=>{if(live)status("error");});
    }
    function guard(e:BeforeUnloadEvent){
      if(sending.current||pending.current){e.preventDefault();e.returnValue=true;}
    }
    function hidden(){if(document.hidden)void flush();}
    window.addEventListener("beforeunload",guard);
    document.addEventListener("visibilitychange",hidden);
    return ()=>{
      live=false;
      if(timer.current)clearTimeout(timer.current);
      window.removeEventListener("beforeunload",guard);
      document.removeEventListener("visibilitychange",hidden);
    };
  },[]);

  async function flush(){
    if(sending.current||conflict.current||!session.current||!pending.current)return;
    sending.current=true;
    status("saving");
    try{
      while(pending.current){
        const draft=pending.current;
        if(occasionError(draft)){status("invalid");return;}
        pending.current=null;
        try{
          const res=await fetch(api,{method:"POST",headers:{"Content-Type":"application/json"},
            body:JSON.stringify({...session.current,draft}),keepalive:true});
          if(res.status===409)conflict.current=true;
          if(!res.ok)throw Error();
          const row:Saved=await res.json();
          session.current=row;
          commit(row);
          if(row.revision===1)history.replaceState(null,"","?draft="+row.id);
        }catch{
          pending.current??=draft;
          status(conflict.current?"conflict":"error");
          return;
        }
      }
      status("saved");
    }finally{sending.current=false;}
  }
  function update(next:Draft){
    if(!session.current||conflict.current)return;
    set(next);
    pending.current=next;
    status(occasionError(next)?"invalid":"saving");
    if(timer.current)clearTimeout(timer.current);
    timer.current=setTimeout(flush,350);
  }
  function reload(){
    pending.current=null;
    location.reload();
  }
  return {draft,state,saved,update,flush,reload,ready:!!session.current};
}

export function DraftList(){
  const [rows,set]=useState<Array<{id:string;name:string;restaurant:string;revision:number}>>([]);
  const [failed,fail]=useState(false);
  useEffect(()=>{
    fetch(api,{cache:"no-store"}).then(res=>{
      if(!res.ok)throw Error();
      return res.json();
    }).then(set).catch(()=>fail(true));
  },[]);
  if(failed)return <p role="alert">Could not open saved drafts. Reload to retry.</p>;
  return rows.length?<section aria-label="Local drafts"><h2>Saved drafts</h2>{rows.map(row=>
    <a key={row.id} href={"/studio/drops/setup?draft="+row.id}
      style={{display:"block",padding:14,background:"white",borderRadius:10,color:"#171716",marginBottom:10}}>
      <b>{row.name||"Untitled Drop"}</b> · {row.restaurant||"No restaurant yet"} · v{row.revision}
    </a>)}</section>:null;
}
