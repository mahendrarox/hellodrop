import {useEffect,useState,type CSSProperties} from "react";
import {LogoLockup} from "../../../logo-lockup";
import {LOGO_RED} from "../../../logo-icon";
import {Film} from "../../../p1a-preview/market";
import {OfferFace} from "../../../p1a-preview/offer-face";
import {ClockReading} from "../../../p1a-preview/drop-clock";
import {FeedSheet} from "../../../p1a-preview/sheets";
import {anonymous,pickupSlotText,wholeDollars,type FaceSettings} from "../../../../lib/feed/face";
import {withDate} from "../../../../lib/feed/near-date";
import {fulfillment} from "../../../../lib/alerts/placement";
import type {Saved} from "../../../../lib/drops/studio-db";
import {previewSlide} from "../../../../lib/drops/preview-slide";
import "../../../p1a-preview/face.css";
import "../../../p1a-preview/food.css";
import "../../../p1a-preview/market.css";

const settings:FaceSettings={previewAsLive:true,livePayments:"off",claimsPaused:false,dropListEnabled:false};
export function Customer({saved,back,trial}:{saved:Saved;back:()=>void;trial?:{paid:number;open:()=>void;visible:boolean;sheet:import("react").ReactNode}}){
  const [details,show]=useState(false);
  const slide=previewSlide(saved),entry=slide.drops[0],run=entry.run;
  if(trial)run.paid_units=trial.paid;
  const covered=details||!!trial?.visible;
  const [clock,tick]=useState(Date.now);
  useEffect(()=>{
    const timer=setInterval(()=>tick(Date.now()),1000);
    return ()=>clearInterval(timer);
  },[]);
  // The real closing time. A Drop that opens later is shown as it will look at opening.
  // Never enable checkout or change the dates on the saved revision.
  const now=Math.max(clock,Date.parse(run.opens_at));
  const start=Date.parse(run.use_starts_at),end=Date.parse(run.closes_at),zone=slide.area.time_zone,left=run.quantity-run.paid_units;
  const price=wholeDollars(run.price_cents);
  const props={slide,entry,now,
    settings:trial?{...settings,studioTest:{paid:trial.paid,open:()=>{show(false);trial.open();}}}:settings,customer:anonymous};
  return <main className="p1a-shell" style={{"--hd-logo-red":LOGO_RED} as CSSProperties}>
    <div className="p1a-viewport">
      <div style={{height:"100%"}} inert={covered}>
        <div className="market-frame market-preview">
          <header className="market-toolbar">
            <LogoLockup size={58}/>
            <span>{trial?"Private test":"Live preview"} · v{saved.revision}</span>
            <button onClick={back}>← Studio</button>
          </header>
          <p className="market-tagline">Say hello before it&apos;s gone.</p>
          <OfferFace run={run} seller={slide.restaurant.name} area={slide.area.name}
            film={<Film src={run.video_url} poster={run.poster_url} covered={covered}/>}
            pickup={fulfillment(run.format).window+" "+withDate(pickupSlotText(start,Date.parse(run.use_ends_at),zone),start,now,zone)}
            stock={left+" left"} left={left>0}
            details={<button type="button" className="market-more" data-testid="p1a-quiet" onClick={()=>show(true)}>View details</button>}
            clock={<ClockReading full reading={{end,ms:end-now}} zone={zone}/>}>
            <button type="button" className={trial?"p1a-button trial-cta":"p1a-button preview-claim"} data-testid="p1a-action"
              disabled={!trial} onClick={trial&&(()=>{show(false);trial.open();})}>{trial?.paid?"View my pass":"Claim for "+price}</button>
          </OfferFace>
        </div>
      </div>
      {trial?.sheet}
      {details&&<FeedSheet {...props} area={slide.area} kind="details" onChange={()=>{}} onClose={()=>show(false)}/>}
    </div>
  </main>;
}
