import {useEffect,useState,type CSSProperties} from "react";
import {LogoLockup} from "../../../logo-lockup";
import {LOGO_RED} from "../../../logo-icon";
import {FaceSlide} from "../../../p1a-preview/face";
import {FeedSheet} from "../../../p1a-preview/sheets";
import {anonymous,type FaceSettings} from "../../../../lib/feed/face";
import type {Saved} from "../../../../lib/drops/studio-db";
import {previewSlide} from "../../../../lib/drops/preview-slide";

const settings:FaceSettings={previewAsLive:true,livePayments:"off",claimsPaused:false,dropListEnabled:false};
export function Customer({saved,back,trial}:{saved:Saved;back:()=>void;trial?:{paid:number;open:()=>void;visible:boolean;sheet:import("react").ReactNode}}){
  const [details,show]=useState(false);
  const slide=previewSlide(saved);
  if(trial)slide.drops[0].run.paid_units=trial.paid;
  const covered=details||!!trial?.visible;
  // Rehearse the last 47 hours of the real window even for a future Drop.
  // Never enable checkout or change the dates on the saved revision.
  const [offset]=useState(()=>{
    const {opens_at,closes_at}=slide.drops[0].run;
    return Math.max(0,Math.max(Date.parse(opens_at),Date.parse(closes_at)-47*3600000)-Date.now());
  });
  const [now,tick]=useState(Date.now);
  useEffect(()=>{
    const timer=setInterval(()=>tick(Date.now()),1000);
    return ()=>clearInterval(timer);
  },[]);
  const props={slide,entry:slide.drops[0],now:now+offset,
    settings:trial?{...settings,studioTest:{paid:trial.paid,open:()=>{show(false);trial.open();}}}:settings,customer:anonymous};
  return <main className="p1a-shell" style={{"--hd-logo-red":LOGO_RED} as CSSProperties}>
    <div className="p1a-viewport">
      <div style={{height:"100%"}} inert={covered}>
        <header className="p1a-header" style={{justifyContent:"space-between"}}>
          <LogoLockup size={52}/>
          <span style={{fontSize:12,fontWeight:750,padding:"8px 12px",background:"#161616df",borderRadius:20}}>{trial?"Private test":"Live preview"} · v{saved.revision}</span>
          <button onClick={back} style={{borderRadius:24,padding:"12px 16px",background:"#161616df",color:"white",fontWeight:600}}>← Studio</button>
        </header>
        <div className="p1a-track">
          <FaceSlide {...props} active next={false} covered={covered} onDetails={()=>show(true)}
            onSelect={()=>{}} onPrecise={async()=>{}}/>
        </div>
      </div>
      {trial?.sheet}
      {details&&<FeedSheet {...props} area={slide.area} kind="details" onChange={()=>{}} onClose={()=>show(false)}/>}
    </div>
  </main>;
}
