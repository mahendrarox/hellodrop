import {useEffect,useState,type CSSProperties} from "react";
import {LogoLockup} from "../../../logo-lockup";
import {LOGO_RED} from "../../../logo-icon";
import {FaceSlide} from "../../../p1a-preview/face";
import {FeedSheet} from "../../../p1a-preview/sheets";
import {anonymous,type FaceSettings} from "../../../../lib/feed/face";
import type {Saved} from "../../../../lib/drops/studio-db";
import {previewSlide} from "../../../../lib/drops/preview-slide";

const settings:FaceSettings={livePayments:"off",claimsPaused:false,dropListEnabled:false};
export function Customer({saved,back}:{saved:Saved;back:()=>void}){
  const [details,show]=useState(false);
  const [now,tick]=useState(Date.now);
  useEffect(()=>{
    const timer=setInterval(()=>tick(Date.now()),1000);
    return ()=>clearInterval(timer);
  },[]);
  const slide=previewSlide(saved);
  const props={slide,entry:slide.drops[0],now,settings,customer:anonymous};
  return <main className="p1a-shell" style={{"--hd-logo-red":LOGO_RED} as CSSProperties}>
    <div className="p1a-viewport">
      <div style={{height:"100%"}} inert={details}>
        <header className="p1a-header" style={{justifyContent:"space-between"}}>
          <LogoLockup size={52}/>
          <button onClick={back} style={{borderRadius:24,padding:"12px 16px",background:"#161616df",color:"white",fontWeight:600}}>← Studio · v{saved.revision}</button>
        </header>
        <div className="p1a-track">
          <FaceSlide {...props} active next={false} covered={details} onDetails={()=>show(true)}
            onSelect={()=>{}} onPrecise={async()=>{}}/>
        </div>
      </div>
      {details&&<FeedSheet {...props} area={slide.area} kind="details" onChange={()=>{}} onClose={()=>show(false)}/>}
    </div>
  </main>;
}
