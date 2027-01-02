"use client";
import {brandRed} from "../../../../lib/brand";
import {useEffect,useRef,useState} from "react";
import {occasionError} from "../../../../lib/drops/occasion";
import {empty,type Draft} from "../../../../lib/drops/setup";
import {PublicationBoard} from "../publication-board";
import {usePublicationMode} from "../publication-mode";
import type {Saved} from "../../../../lib/drops/studio-db";
import {studioList,type StudioListRow,type DisplayRow} from "../../../../lib/drops/studio-list";

export const api="/api/studio-drafts";
export const mediaUrl=(id:string)=>api+"?media="+id;
type State="invalid"|"loading"|"new"|"saving"|"saved"|"conflict"|"locked"|"error";
export function useDraft(hosted=false){
  const catalog=usePublicationMode();
  const [initial]=useState<Draft>(()=>hosted?{...empty,cuisine:"Indian"}:empty);
  const [draft,set]=useState(initial);
  const [state,status]=useState<State>("loading");
  const [saved,commit]=useState<Saved|null>(null);
  const session=useRef<Saved|null>(null);
  const pending=useRef<{draft:Draft;locate:boolean}|null>(null);
  const sending=useRef(false);
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const conflict=useRef(false);

  useEffect(()=>{
    let live=true;
    const params=new URL(location.href).searchParams;
    const copy=catalog?params.get("copy"):null;
    const id=copy??params.get("draft");
    if(id===null){
      session.current={id:crypto.randomUUID(),revision:0,draft:initial};
      status("new");
    }else{
      fetch(api+"?id="+encodeURIComponent(id),{cache:"no-store"}).then(async res=>{
        if(!res.ok)throw Error();
        const row:Saved=await res.json();
        if(!live)return;
        if(copy!==null){
          // Copy terms only. First edit saves revision 1 with no decisions or orders.
          set(row.draft);
          session.current={id:crypto.randomUUID(),revision:0,draft:row.draft};
          status("new");
          return;
        }
        if(catalog){
          const result=await fetch("/api/publish-drop?role=studio",{cache:"no-store"});
          if(!result.ok)throw Error();
          const list=await result.json();
          if(!live)return;
          if(list.some((r:{id:string;remaining:number|null})=>r.id===id&&r.remaining!=null)){
            commit(row);
            status("locked");
            return;
          }
        }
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
        const job=pending.current;
        const {draft,locate}=job;
        if(occasionError(draft)){status("invalid");return;}
        pending.current=null;
        try{
          const res=await fetch(api+(locate?"?locate=1":""),{method:"POST",headers:{"Content-Type":"application/json"},
            body:JSON.stringify({...session.current,draft}),keepalive:true});
          if(res.status===409){
            conflict.current=true;
            if((await res.json().catch(()=>null))?.error==="published"){
              pending.current=null;
              status("locked");
              return;
            }
          }
          if(!res.ok)throw Error();
          const row:Saved=await res.json();
          session.current=row;
          commit(row);
          if(row.revision===1)history.replaceState(null,"","?draft="+row.id);
        }catch{
          pending.current??=job;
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
    pending.current={draft:next,locate:false};
    status(occasionError(next)?"invalid":"saving");
    if(timer.current)clearTimeout(timer.current);
    timer.current=setTimeout(flush,350);
  }
  function retryLocation(){
    const row=session.current;
    if(!hosted||state!=="saved"||sending.current||pending.current||conflict.current||!row||row.revision<1||
      row.draft.restaurantPin||!row.draft.address.trim()||!row.draft.city.trim())return;
    pending.current={draft:row.draft,locate:true};
    void flush();
  }
  function reload(){
    pending.current=null;
    location.reload();
  }
  return {draft,state,saved,update,flush,reload,retryLocation,ready:!!session.current};
}

export function CopyLink({id}:{id:string}){
  return <a style={{display:"inline-block",lineHeight:"44px"}} href={"/studio/drops/setup?copy="+id}>Make a copy</a>;
}

type DraftRow={id:string;name:string;restaurant:string;revision:number};
export function DraftList({archive=false}:{archive?:boolean}){
  const catalog=usePublicationMode();
  const [rows,set]=useState<DraftRow[]>();
  const [summary,setSummary]=useState<StudioListRow[]>();
  const [search,setSearch]=useState("");
  const [summaryFailed,setSummaryFailed]=useState(false);
  const [published,showPublished]=useState<Set<string>>();
  const [failed,fail]=useState(false);
  const [busy,working]=useState(false);
  const [message,note]=useState("");
  const [target,choose]=useState<DraftRow>();
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    fetch(api,{cache:"no-store"}).then(res=>{
      if(!res.ok)throw Error();
      return res.json();
    }).then(set).catch(()=>fail(true));
  },[]);
  useEffect(()=>{
    if(!archive)return;
    let active=true;
    fetch(api+"?summary=1",{cache:"no-store"}).then(async res=>{
      if(!res.ok)throw Error();
      const data:unknown=await res.json();
      if(!Array.isArray(data)||data.some(row=>!row||typeof row.id!=="string"||
        !Number.isSafeInteger(row.revision)||["name","restaurant","address","city","date","start","end","price","stock","status"].some(key=>typeof row[key]!=="string")||
        !(row.remaining===null||Number.isSafeInteger(row.remaining))))throw Error();
      if(active)setSummary(data as StudioListRow[]);
    }).catch(()=>{if(active)setSummaryFailed(true);});
    return ()=>{active=false;};
  },[archive]);
  async function confirm(){
    if(!target||busy)return;
    const {id,revision}=target;
    working(true);
    try{
      const res=await fetch(api+"?archive=1",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id,revision})});
      if(res.status===409){
        note("This Drop may have changed or still have an open pickup, payment or refund. Reload and check before archiving.");
        return;
      }
      if(!res.ok||!(await res.json()).archived)throw Error();
      set(previous=>previous?.filter(row=>row.id!==id));
      note("Drop archived. Orders and passes are saved.");
    }catch{note("Couldn’t confirm the archive. Reload to check the list.");}
    finally{working(false);dialog.current?.close();}
  }
  if(failed)return <p role="alert">Could not open saved drafts. Reload to retry.</p>;
  if(!rows)return archive?<p>Loading Drops…</p>:null;
  if(!archive&&!rows.length)return null;
  // A summary is usable only when every visible legacy row has its exact
  // saved revision. Never present stale terms after a concurrent edit.
  const byId=new Map(summary?.map(row=>[row.id,row]));
  const matching=rows.map(row=>byId.get(row.id)).filter((row):row is StudioListRow=>!!row);
  const grouped=archive&&!!summary&&matching.length===rows.length&&
    rows.every(row=>byId.get(row.id)?.revision===row.revision);
  const groups=grouped?studioList(matching,search):[];
  const renderRow=(row:DraftRow,detail?:DisplayRow)=><div key={row.id} style={{display:"flex",alignItems:"center",padding:8,background:"white",borderRadius:10,marginBottom:10,gap:4}}>

      <div style={{padding:12,color:"#171716",flex:1,overflowWrap:"anywhere"}}>
        {archive&&catalog&&(!published||published.has(row.id))?
          <><b>{row.name||"Untitled Drop"}</b> · {row.restaurant} · v{row.revision}
            {published?<><br/>Published · Locked<br/><CopyLink id={row.id}/></>:" · Checking status…"}</>:
          <a href={"/studio/drops/setup?draft="+row.id} style={{display:"block",color:"inherit"}}>
            <b>{row.name||"Untitled Drop"}</b> · {row.restaurant||"No restaurant yet"} · v{row.revision}
          </a>}
        {detail&&<div style={{display:"grid",gap:4,fontSize:14,marginTop:8}}>
          <span>{detail.date&&detail.start&&detail.end?detail.date+" · "+detail.start+"–"+detail.end+" CT":"Pickup time not set"}</span>
          <span>{detail.price?"$"+detail.price:"Price not set"} · {detail.remaining===null?"Remaining unavailable":detail.remaining+" left"}{detail.stock?" of "+detail.stock:""}</span>
          <span>{detail.groupStatus}</span>
        </div>}
      </div>
      {archive&&<button disabled={busy} style={{padding:14,border:0,background:"transparent",fontWeight:600,color:brandRed,minHeight:44,minWidth:44,flexShrink:0}}
        onClick={()=>{choose(row);note("");dialog.current?.showModal();}}>Archive</button>}
    </div>;
  return <>{archive&&catalog&&<PublicationBoard role="studio" key={rows.length} onPublished={showPublished}/>}<section aria-label="Local drafts"><h2>Saved drafts</h2>
    {message&&<p role="status">{message}</p>}
    {!rows.length&&<p>No Drops yet.</p>}
    {grouped?<><label style={{display:"grid",gap:6,marginBlock:12}}>Search restaurant or Drop
      <input type="search" value={search} onChange={event=>setSearch(event.target.value)}
        style={{boxSizing:"border-box",width:"100%",minHeight:44,fontSize:16,padding:10}}/>
      </label>
      {groups.map(group=><details key={group.key} open style={{marginBlock:12,border:"1px solid #ddd",borderRadius:10,padding:8,overflowWrap:"anywhere"}}>
        <summary style={{minHeight:44,cursor:"pointer",padding:8,fontWeight:700,boxSizing:"border-box"}}>
          {group.restaurant||"No restaurant yet"} · {group.rows.length} {group.rows.length===1?"Drop":"Drops"}
          <small style={{display:"block",fontWeight:400}}>{[group.address,group.city].filter(Boolean).join(", ")||"Location not confirmed"}</small>
        </summary>
        {group.rows.map(row=>renderRow(row,row))}
      </details>)}
      {rows.length>0&&!groups.length&&<p>No matching Drops.</p>}
    </>:<>
      {archive&&(summaryFailed||summary)&&<p>Grouped details unavailable. Saved drafts are still available below. Reload to retry.</p>}
      {rows.map(row=>renderRow(row))}
    </>}
    {archive&&<dialog ref={dialog} aria-labelledby="archive-title" onCancel={e=>{if(busy)e.preventDefault();}}
      style={{maxWidth:"min(340px,80vw)",border:0,borderRadius:18,padding:22}}>
      <h2 id="archive-title">Archive {target?.name||"Untitled Drop"}?</h2>
      <p>{target?.restaurant} · v{target?.revision}</p>
      <p>Remove it from this list and keep all orders and passes. Open pickups, payments and refunds must finish first.</p>
      <button disabled={busy} style={{minHeight:46,padding:"0 16px"}} onClick={()=>dialog.current?.close()}>Keep Drop</button>{" "}
      <button disabled={busy} style={{minHeight:46,padding:"0 16px",background:brandRed,color:"white",border:0,borderRadius:8}} onClick={confirm}>{busy?"Archiving…":"Confirm archive"}</button>
    </dialog>}
  </section></>;
}
