"use client";
import {useEffect,useState,type CSSProperties} from "react";
import {LogoLockup} from "../logo-lockup";
import {LOGO_RED} from "../logo-icon";
import {FaceSlide} from "../p1a-preview/face";
import {FeedSheet} from "../p1a-preview/sheets";
import {anonymous,type FaceSettings} from "../../lib/feed/face";
import {currentRun,type RestaurantSlide} from "../../lib/feed/model";
const settings:FaceSettings={livePayments:"off",claimsPaused:false,dropListEnabled:false};

export function PublishedFeed(){
  const [slides,set]=useState<RestaurantSlide[]>();
  const [selected,select]=useState("");
  const [details,show]=useState("");
  const [now,tick]=useState(Date.now);
  const [failed,fail]=useState(false);
  useEffect(()=>{
    let live=true,serial=0;
    async function refresh(){
      const ticket=++serial;
      try{
        const res=await fetch("/api/local-drops?role=customer",{cache:"no-store",signal:AbortSignal.timeout(8000)});
        if(!res.ok)throw Error();
        const rows=await res.json();
        if(live&&ticket===serial){set(rows);fail(false);}
      }catch{if(live&&ticket===serial){set([]);fail(true);}}
    }
    void refresh();
    const timer=setInterval(()=>tick(Date.now()),1000);
    const poll=setInterval(refresh,10000);
    window.addEventListener("focus",refresh);
    window.addEventListener("pageshow",refresh);
    return ()=>{live=false;clearInterval(timer);clearInterval(poll);
      window.removeEventListener("focus",refresh);window.removeEventListener("pageshow",refresh);};
  },[]);
  const available=slides?.filter(s=>currentRun(s.drops.map(d=>d.run),now));
  const key=(s:RestaurantSlide)=>s.drops[0].run.id+"-"+s.drops[0].run.run_number;
  const slide=available?.find(s=>key(s)===selected)??available?.[0];
  if(!slide)return <main style={{padding:32,textAlign:"center",background:"#111",color:"white",minHeight:"100dvh"}}>
    <LogoLockup size={70}/><h1>{failed?"Feed unavailable":slides?"No live Drops":"Loading Drops…"}</h1>
    <p>Local feed · Payments off</p>
  </main>;
  const props={slide,entry:slide.drops[0],now,settings,customer:anonymous};
  const expanded=details===key(slide);
  return <main className="p1a-shell" style={{"--hd-logo-red":LOGO_RED} as CSSProperties}>
    <div className="p1a-viewport">
      <div style={{height:"100%"}} inert={expanded}>
        <header className="p1a-header">
          <LogoLockup size={52}/>
          <span style={{fontSize:12,fontWeight:750,padding:10,background:"#111d",borderRadius:22}}>Local feed · Payments off</span>
          {available&&available.length>1&&<button style={{minHeight:44,marginLeft:"auto",color:"white",background:"#111d",borderRadius:24,padding:"0 14px"}}
            onClick={()=>select(key(available[(available.indexOf(slide)+1)%available.length]))}>Next →</button>}
        </header>
        <div className="p1a-track">
          <FaceSlide key={key(slide)} {...props} active next={false} covered={expanded} onDetails={()=>show(key(slide))}
            onSelect={()=>{}} onPrecise={async()=>{}}/>
        </div>
      </div>
      {expanded&&<FeedSheet {...props} area={slide.area} kind="details" onChange={()=>{}} onClose={()=>show("")}/>}
    </div>
  </main>;
}
