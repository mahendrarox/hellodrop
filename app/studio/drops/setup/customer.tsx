import {useEffect,useRef,useState,type CSSProperties} from "react";
import {LogoLockup,SheetLogo} from "../../../logo-lockup";
import {LOGO_RED} from "../../../logo-icon";
import {Film} from "../../../p1a-preview/market";
import {OfferFace} from "../../../p1a-preview/offer-face";
import {CheckoutSummary,CheckoutQuantity,CheckoutForm,testRefundCopy} from "../../../p1a-preview/checkout-summary";
import {ClockReading} from "../../../p1a-preview/drop-clock";
import {FeedSheet} from "../../../p1a-preview/sheets";
import {anonymous,pickupSlotText,wholeDollars,type FaceSettings} from "../../../../lib/feed/face";
import {previewAvailability} from "../../../../lib/feed/near-date";
import {fulfillment} from "../../../../lib/alerts/placement";
import {guests,seatingLine} from "../../../../lib/drops/dine-in";
import type {Saved} from "../../../../lib/drops/studio-db";
import {priceFor} from "../../../../lib/drops/setup";

import {previewSlide} from "../../../../lib/drops/preview-slide";
import "../../../p1a-preview/face.css";
import "../../../p1a-preview/food.css";
import "../../../p1a-preview/market.css";

const settings:FaceSettings={previewAsLive:true,livePayments:"off",claimsPaused:false,dropListEnabled:false};
export function Customer({saved,back,trial}:{saved:Saved;back:()=>void;trial?:{paid:number;open:()=>void;visible:boolean;sheet:import("react").ReactNode;practice?:boolean}}){
  const [details,show]=useState(false);
  const [checkout,showCheckout]=useState(false);
  const openCheckout=()=>{show(false);if(trial)trial.open();else showCheckout(true);};
  const slide=previewSlide(saved),entry=slide.drops[0],run=entry.run;
  if(trial&&!trial.practice)run.paid_units=trial.paid;
  const covered=details||checkout||!!trial?.visible;
  const [clock,tick]=useState(Date.now);
  useEffect(()=>{
    const timer=setInterval(()=>tick(Date.now()),1000);
    return ()=>clearInterval(timer);
  },[]);
  // Rehearse the live design without advancing its deadline to a future opening.
  // Never enable checkout or change the dates on the saved revision.
  const now=Math.max(clock,Date.parse(run.opens_at));
  const start=Date.parse(run.use_starts_at),end=Date.parse(run.closes_at),zone=slide.area.time_zone;
  const {stock,left,closed,reading}=previewAvailability(end,clock,run.quantity,run.paid_units);
  const price=wholeDollars(run.price_cents),hasPass=!!trial?.paid;
  const unavailable=closed||left===0;
  const props={slide,entry,now,
    settings:{...settings,studioTest:{paid:trial?.paid??0,open:openCheckout,practice:trial?.practice}},customer:anonymous};
  return <main className="p1a-shell" style={{"--hd-logo-red":LOGO_RED} as CSSProperties}>
    <div className="p1a-viewport">
      <div style={{height:"100%"}} inert={covered}>
        <div className="market-frame market-preview">
          <header className="market-toolbar">
            <LogoLockup size={58}/>
            <span>{trial?"Private test":"Live preview"} · v{saved.revision}</span>
            <button onClick={back}>← Studio</button>
          </header>
          <p className="market-tagline">{trial?.practice?"Practice. No real charge or food.":"Say hello before it\'s gone."}</p>
          <OfferFace run={run} seller={slide.restaurant.name} area={slide.area.name}
            film={<Film src={run.video_url} poster={run.poster_url} covered={covered}/>}
            pickup={fulfillment(run.format).window+" "+pickupSlotText(start,Date.parse(run.use_ends_at),zone)}
            stock={stock} left={!unavailable} price={hasPass||unavailable?price:undefined}
            details={<button type="button" className="market-more" data-testid="p1a-quiet" onClick={()=>show(true)}>More info</button>}
            clock={<ClockReading full reading={reading} zone={zone}/>}>
            <button type="button" className={trial?"p1a-button trial-cta":"p1a-button preview-claim"} data-testid="p1a-action"
              disabled={unavailable&&!hasPass} onClick={openCheckout}>{hasPass?"View my pass":closed?"Back soon":left===0?"Sold out":"Claim for "+price}</button>
          </OfferFace>
        </div>
      </div>
      {trial?.sheet}
      {checkout&&!trial&&<PreviewCheckout saved={saved} reading={reading} slot={pickupSlotText(start,Date.parse(run.use_ends_at),zone)} back={()=>showCheckout(false)} close={back}/>}
      {details&&<FeedSheet {...props} area={slide.area} kind="details" onChange={()=>{}} onClose={()=>show(false)}/>}
    </div>
  </main>;
}

function PreviewCheckout({saved,reading,slot,back,close}:{
  saved:Saved;reading:ReturnType<typeof previewAvailability>["reading"];slot:string;back:()=>void;close:()=>void;
}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [qty,quantity]=useState(1);
  const d=saved.draft,q=priceFor(d,qty);
  const money=(n:number)=>"$"+(n/100).toFixed(2);
  useEffect(()=>{dialog.current?.showModal();},[]);
  return <dialog ref={dialog} className="market-checkout studio-estimate" aria-label="Checkout preview"
    onCancel={event=>{event.preventDefault();back();}}>
    <div className="checkout-header"><SheetLogo/>
      <div className="checkout-clock"><ClockReading reading={reading} zone="America/Chicago" compact full/></div>
      <button type="button" className="p1b-small checkout-close" aria-label="Close" onClick={close}>×</button>
    </div>
    <div className="estimate-nav"><button type="button" onClick={back}>← Back to Drop</button>
      <strong>Checkout preview · Not for sale</strong></div>
    {q&&<CheckoutForm sticky busy saving practice onPay={()=>{}}
      summary={<CheckoutSummary name={d.name} poster={"/api/studio-drafts?media="+d.poster} feeds={Number(d.feeds)} stock={d.stock+" left · "+(Number(d.stock)-qty)+" after your order"}>
        <p className="checkout-seller">{d.restaurant} · {d.city}</p>
        <CheckoutQuantity count={qty} max={Math.min(Number(d.limit),Number(d.stock))} onChange={quantity}/>
      </CheckoutSummary>}
      fulfillment={<div className="checkout-fulfillment">
        <strong className="checkout-window">{fulfillment(d.format).window} {slot}</strong>
        <a target="_blank" rel="noreferrer" href={"https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(d.address)}>{d.address}</a>
        {d.format==="dine_in"&&<p>{guests(Number(d.feeds)*qty)}. {seatingLine}</p>}
        <p>{d.contents}</p><p>Feeds {d.feeds} per {d.unit} · Allergens — {d.contains.join(", ")}</p>
      </div>}
      phoneHelp={<small id="fictional">For your order and pickup. No account needed.</small>}
      total={money(q.total)} tax={d.mode==="included"?"Tax included":"Includes "+money(q.tax)+" tax"}
      notice="Read-only estimate. No claim, hold, order or payment." button={"Pay "+money(q.total)}>
      <small>{testRefundCopy}</small>
      <small>{qty} {qty===1?d.unit:d.plural} before tax {money(q.food)} · Tax {money(q.tax)}</small>
    </CheckoutForm>}
  </dialog>;
}
