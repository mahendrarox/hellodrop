"use client";
import {validPriceCents} from "../../lib/drops/limits";

import {LogoIcon} from "../logo-icon";
import {PassQr} from "../pass-qr";
import {AlertForm,useDevice} from "../alerts/forms";
import {guests,seatingLine,serving} from "../../lib/drops/dine-in";
import {SavePass} from "../passes/save-pass";
import {createContext, useContext, useEffect, useRef, useState} from "react";
import type {CheckoutOffer} from "../../scripts/direct-checkout/commerce";
import {openingPollDelay,remaining,type OpeningWindow} from "../../lib/feed/window";
import {paymentLine} from "../../lib/money/payment-line";
import {pickupSlotText,wholeDollars} from "../../lib/feed/face";

import type {SlideDrop,RestaurantSlide} from "../../lib/feed/model";
import {successText} from "../../lib/alerts/placement";
import {Distance} from "./more-info";
import {CheckoutSummary,CheckoutQuantity,testRefundCopy} from "./checkout-summary";
import {shareCurrent} from "../../lib/feed/sheets";

type CancelTarget={id:string;version:string;closesAt:number;total:number;tax:number};
type CancellationRecord={reference:string;at:number;total:number;tax:number};
type PickupReceipt=NonNullable<CheckoutOffer["receipt"]>&{dineIn?:boolean;feeds?:number;name?:string;seller?:string;address?:string;contents?:string;total?:number;used?:string|null;pickupCode?:string;pickupStart?:string;pickupEnd?:string;version?:string;expired?:boolean;reference?:string;lastFour?:string;alertTicked?:boolean;customerCancel?:CancelTarget;customerCancellationLimited?:boolean;customerCancellationClosed?:boolean};
type Offer=CheckoutOffer & {
  dineIn?:boolean;feeds?:number;unit?:string;holdMinutes?:number;
  stopped?:boolean;customerCancellations?:CancellationRecord[];openingWindow?:OpeningWindow;
  prices?:{total:number;tax:number}[];quantity?:number;taxMode?:"added"|"included";sampledAt?:number;passSms?:string;stripe?:boolean;version?:string;
  own: (NonNullable<CheckoutOffer["own"]>&{id?:string})|null;
  receipt?:PickupReceipt; rehearsal?:boolean;renewalBlocked?:"earnings"|"storage"|"codes";previousPasses?:PickupReceipt[];previousPage?:number;previousHasMore?:boolean;details?:{city?:string;address:string;contents:readonly string[];restaurantPhone?:string;supportPhone?:string};
};
const refusals:Record<string,string>={
  expired:"Checkout expired. Start a new claim.",
  "cancellation-limit":"This number has reached the 2-cancellation limit for this Drop. No more claims or cancellations are available.",
  "cancellation-closed":"Claims have closed. This test order cannot be refunded.",
  unavailable:"This order is no longer eligible for cancellation.",
  access:"Cancellation is unavailable for this order.",
  paused:"Claims are paused.",
  input:"Enter a fictional number in the range shown.",
  wait:"A checkout is already open for this number. Finish it in the original browser.",
  limit:"That exceeds the limit for this number.",
  rate:"Please wait ten minutes before trying again.",
  capacity:"Another buyer held a tray. Check the new quantity.",
  retry:"Checking payment status. Please try again shortly.",
  "fixture-storage":"Test batch needs operator attention. Your existing passes are safe.",
  "fixture-reset-storage":"Test reset is unavailable until the batch storage is reviewed. Your existing pass is safe."
};

export function useReservation(enabled:boolean, open:()=>void, simulated=false, studio=false, expectedRun?:string,catalogSource?:string) {
  const [offer,setOffer]=useState<Offer>();
  const device=useDevice();
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const [saving,setSaving]=useState(false);
  const flight=useRef<AbortController|null>(null);
  const timer=useRef<number|undefined>(undefined);
  const historyPage=useRef(0);
  const returned=useRef(false);
  async function update(order?:{units:number;phone:string;alertRequest?:string;website?:string;nextDrop?:boolean;nextDropVersion?:string;previous?:string}|{cancel:CancelTarget}|"resume"|"reset",page?:number){
    if(!enabled||flight.current)return;
    const cancellation=typeof order==="object"&&"cancel" in order?order.cancel:undefined;
    if(cancellation&&(!studio||!simulated||offer?.stripe||!offer?.customerCancellations))return;
    if(order)historyPage.current=0;
    if(page!==undefined)historyPage.current=page;
    clearTimeout(timer.current);
    const request=new AbortController();
    flight.current=request;
    setBusy(true);
    setSaving(!!order);
    const timeout=setTimeout(()=>request.abort(),22000);
    let delay=10000;
    try{
      const opts={cache:"no-store" as const,signal:request.signal};
      const checkReturn=studio&&!order&&!returned.current&&location.hash==="#checkout";
      const current=new URL(location.href);
      const token=catalogSource!==undefined?catalogSource:studio&&!order&&current.pathname.endsWith("/studio/drop-"+expectedRun?.slice(7))&&
        /^\?hdsrc=[a-f0-9]{64}$/.test(current.search)?current.searchParams.get("hdsrc"):null;
      const simulate=(action:string)=>fetch(studio?"/api/simulation?run=studio":"/api/simulation",{...opts,method:"POST",
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify({action,...((action==="offer"||catalogSource!==undefined&&action==="hold")&&token?{sourceToken:token}:{}),...(checkReturn?{checkReturn:true}:{}),version:offer?.version??(studio?expectedRun?.replace(/^studio-(.+)-(\d+)$/,"$1:$2"):undefined),historyPage:historyPage.current,...(action==="customer-cancel"&&cancellation?{id:cancellation.id,version:cancellation.version}:order==="resume"?{id:offer?.own?.id}:typeof order==="object"&&!cancellation?order:{})})});
      let response=simulated?await simulate(!order?"offer":order==="resume"?"complete":order==="reset"?"reset":cancellation?"customer-cancel":"hold"):order?await fetch(order==="resume"?"/resume":"/pay",{...opts,method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(order)}):await fetch("/offer",opts);
      if(response.headers.get("X-HD-Alert")==="saved")device.join();
      if(order&&!cancellation&&order!=="reset"&&response.ok&&(!simulated||offer?.stripe&&"redirect" in await response.clone().json())){
        const target=new URL((await response.json()).redirect);
        if(target.origin!=="https://checkout.stripe.com"||!/^\/[cg]\/pay\/cs_test_[A-Za-z0-9]+$/.test(target.pathname)||target.username||target.password)throw Error();
        if(flight.current===request)location.assign(target.href);
        return;
      }
      let message="";
      if(cancellation&&response.ok){
        const confirmed=(await response.json()).customerCancellation;
        if(!confirmed||confirmed.reference!==cancellation.id.slice(-8)||confirmed.total!==cancellation.total||confirmed.tax!==cancellation.tax)throw Error();
        message="Test order cancelled. Full simulated refund, including tax.";
        response=await simulate("offer");
      }else if(order&&!response.ok){
        const {error}=await response.json();
        message=refusals[error]??(cancellation?"Couldn’t confirm cancellation. Check My passes before trying again.":"Couldn’t start checkout. Please try again.");
        response=simulated?await simulate("offer"):await fetch("/offer",opts);
      }
      if(!response.ok)throw Error();
      const data:Offer=await response.json();
      if(studio&&(!data.version||"studio-"+data.version.replace(":","-")!==expectedRun))throw Error();
      if(catalogSource===undefined&&token&&location.href===current.href){
        current.searchParams.delete("hdsrc");
        history.replaceState(history.state,"",current.pathname+current.hash);
      }
      if(studio&&data.prices){
        if(!data.name||!data.seller||!validPriceCents(data.cents)||
          !Number.isInteger(data.limit)||data.limit<1||data.limit>4||!Array.isArray(data.prices)||data.prices.length!==data.limit||
          !["included","added"].includes(data.taxMode??"")||data.prices.some((q,i)=>!Number.isSafeInteger(q.tax)||q.tax<0||
            q.total!==data.cents*(i+1)+(data.taxMode==="added"?q.tax:0))||!Number.isInteger(data.free)||data.free<0||
          !Number.isInteger(data.quantity)||data.free>data.quantity!||data.zone!=="America/Chicago"||
          !(Date.parse(data.pickupEnd)>Date.parse(data.pickupStart)))throw Error();
      }else if(data.name!==(studio?"Biryani Test Tray":"Biryani Family Tray")||data.seller!=="Saffron Table"||data.cents!==3200||
        data.limit!==(studio?2:4)||!Number.isInteger(data.free)||data.free<0||data.free>(studio?20:data.version?25:9)||
        data.zone!=="America/Chicago"||!(Date.parse(data.pickupEnd)>Date.parse(data.pickupStart)))throw Error();
      if(flight.current!==request)return;
      if(checkReturn)returned.current=true;
      if(data.previousPage!==undefined)historyPage.current=data.previousPage;
      setOffer({...data,sampledAt:performance.now()});
      if(order||data.own||data.receipt&&!data.receipt.used)setNotice(cancellation?message:data.receipt&&!data.receipt.used&&order!=="reset"?"":message);
      delay=data.own?2500:simulated&&data.receipt&&!data.receipt.used?4000:data.free?15000:5000;
      if(studio&&data.closed&&!data.stopped&&!data.soldOut&&!data.own&&!data.receipt)
        delay=openingPollDelay(data.openingWindow,0,delay);
    }catch{
      if(flight.current===request){setOffer(undefined);setNotice(cancellation?"Couldn’t confirm cancellation. Reload My passes to check before retrying.":"Couldn’t confirm availability. Check again.");}
    }finally{
      clearTimeout(timeout);
      if(flight.current===request){
        flight.current=null;setBusy(false);setSaving(false);
        timer.current=window.setTimeout(()=>void update(),delay);
      }
    }
  }
  useEffect(()=>{
    if(!enabled)return;
    const sync=()=>{if(!document.hidden)void update();};
    sync();
    window.addEventListener("pageshow",sync);
    document.addEventListener("visibilitychange",sync);
    return ()=>{
      clearTimeout(timer.current);
      flight.current?.abort();flight.current=null;
      window.removeEventListener("pageshow",sync);
      document.removeEventListener("visibilitychange",sync);
    };
  },[enabled]);
  useEffect(()=>{
    if(!offer?.claimWindow||offer.closed||offer.sampledAt===undefined)return;
    const ms=remaining(offer.claimWindow,performance.now()-offer.sampledAt);
    if(!Number.isFinite(ms)||ms>2147483647)return;
    const timeout=setTimeout(()=>setOffer(current=>current===offer?{...offer,closed:true}:current),Math.max(0,ms));
    return ()=>clearTimeout(timeout);
  },[offer]);
  if(!enabled)return null;
  const stock=!offer?(notice?"Unavailable":"Checking…"):offer.free?offer.free+" left":offer.soldOut?"Sold out":"All being claimed";
  const pickup=offer?.closed&&!offer.version&&!offer.receipt?"Back soon":offer?pickupSlotText(Date.parse(offer.pickupStart),Date.parse(offer.pickupEnd),offer.zone):"—";
  return {studio,simulated,offer,stock,pickup,busy,saving,notice,update,open:()=>{setNotice("");open();void update();}};
}
export const Reservation=createContext<ReturnType<typeof useReservation>>(null);
export function useTray(entry:SlideDrop){
  const value=useContext(Reservation);
  if(value?.studio)return entry.drop.restaurant_id.startsWith("studio-")||entry.drop.id==="biryani-test-tray"&&entry.drop.restaurant_id==="saffron-table"?value:null;
  return entry.drop.id==="biryani"&&entry.drop.restaurant_id==="saffron-table"&&entry.run.id==="run-biryani"?value:null;
}
export function claimPrice(offer:Offer|undefined){
  return offer&&!offer.receipt&&!offer.problem&&!offer.own&&!offer.closed&&offer.free
    ? wholeDollars(offer.cents) : null;
}
export function Reserve({details=false}:{details?:boolean}){
  const r=useContext(Reservation)!;
  const {offer}=r;
  const available=!!(offer?.receipt||offer?.own||offer?.free||offer?.problem);
  return <>{offer?.renewalBlocked&&<p role="status" data-testid="fixture-renewal-status" style={{fontSize:12,color:details?"#6b3026":"white"}}>Test batch needs operator attention. Existing passes are safe.</p>}<button type="button" className={(details?"p1b-action":"p1a-button")+" trial-cta"}
    data-testid={details?"p1b-action":"p1a-action"} disabled={!available&&(r.busy||offer?.soldOut)||!!(offer?.closed&&!offer.own&&!offer.receipt)}
    onClick={available?r.open:()=>void r.update()}>
    {offer?.receipt?(offer.rehearsal?"View my pass":"View pass"):offer?.problem?"Check payment":offer?.own?"Continue checkout":offer?.closed?"Back soon":claimPrice(offer)?"Claim for "+claimPrice(offer):offer?.soldOut?"Sold out":r.busy?"Checking availability…":"Check again"}
  </button></>;
}
type PassInfo=Pick<Offer,"name"|"seller"|"address"|"dineIn"|"details"|"zone"|"cents"|"pickupStart"|"pickupEnd">;
export function CustomerRefunds({records}:{records?:CancellationRecord[]}){
  return records?.length?<section className="p1b-details" aria-label="Cancelled test orders">{records.map(r=><div key={r.reference} data-testid="customer-refund"><strong>Cancelled · simulated refund ${(r.total/100).toFixed(2)}</strong><p>Order {r.reference} · Includes ${(r.tax/100).toFixed(2)} tax. No real money moved.</p></div>)}</section>:null;
}
export function PickupPass({receipt,offer,onCancel,busy=false,restaurant,dropPath,practice=false}:{receipt:PickupReceipt;offer:PassInfo;onCancel?:(target:CancelTarget)=>void;busy?:boolean;restaurant?:RestaurantSlide["restaurant"];dropPath?:string;practice?:boolean}){
  const d=receipt.contents&&receipt.address?{...offer.details,address:receipt.address,contents:receipt.contents.split("\n")}:offer.details;
  const [confirmCancel,setConfirmCancel]=useState(false);
  const [shareStatus,setShareStatus]=useState("");
  const address=d?.address??offer.address;
  const shareDrop=async()=>{
    if(practice||!dropPath||!/^\/[a-z-]+\/studio\/[a-z0-9-]+$/.test(dropPath))return;
    const result=await shareCurrent(location.origin+dropPath,"HelloDrop · "+(receipt.name??offer.name),{share:navigator.share?.bind(navigator),clipboard:navigator.clipboard});
    setShareStatus(result==="copied"?"Drop link copied.":result==="shared"?"Drop shared.":result==="unavailable"?"Sharing unavailable.":"");
  };
  const cancel=receipt.customerCancel;
  // A receipt keeps its own Drop's terms. Old receipts have no choice and stay pickup.
  const dineIn=receipt.name?receipt.dineIn:offer.dineIn;
  const labels=serving(dineIn);
  const when=receipt.pickupStart&&receipt.pickupEnd?pickupSlotText(Date.parse(receipt.pickupStart),Date.parse(receipt.pickupEnd),offer.zone):pickupSlotText(Date.parse(offer.pickupStart),Date.parse(offer.pickupEnd),offer.zone);
  const active=!receipt.used&&!receipt.expired;
  const paidSummary=<h3>{receipt.units} × {receipt.name??offer.name} · ${((receipt.total??offer.cents*receipt.units)/100).toFixed(2)} paid</h3>;
  return <section className={"customer-pass"+(active?" is-paid":"")} data-testid="customer-pass">
    <div className="customer-pass-code">
      <strong>{receipt.used?labels.used:receipt.expired?labels.ended:"Paid"}</strong>
      {active?<><div className="customer-pass-success"><svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true"><circle cx="17" cy="17" r="17" fill="currentColor"/><path d="m9 17 5 5 11-11" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/></svg><h2>It’s yours.</h2></div>{paidSummary}</>:<h2>{receipt.name??offer.name}</h2>}
      {!receipt.used&&!receipt.expired&&receipt.qr&&<div className="customer-pass-primary-qr"><PassQr src={receipt.qr} alt={practice?"Studio test QR code":"Pickup QR code"} size={240}/></div>}
      {receipt.used?<p>{labels.used}{!practice&&" "+new Date(receipt.used).toLocaleString("en-US",{timeZone:offer.zone})+" CT"}</p>:receipt.expired?<p>{dineIn?"Dine-in hours ended":"Pickup window ended"} · contact HelloDrop for help</p>:receipt.pickupCode?<><p>{labels.instructions}</p><output aria-label={dineIn?"Pass code":"Pickup code"} data-testid="pickup-code">{[...receipt.pickupCode].map((n,i)=><span key={i}>{n}</span>)}</output></>:<p>Original pass code: <b>{receipt.code}</b></p>}
    </div>
    <div className="customer-pass-body">
      {!active&&paidSummary}
      <dl className="p1b-rows"><div><dt>{labels.window}</dt><dd>{when} CT</dd></div>{dineIn&&<div><dt>Seating</dt><dd>{receipt.feeds?guests(receipt.feeds)+". ":""}{seatingLine}</dd></div>}<div><dt>Restaurant</dt><dd>{receipt.seller??offer.seller}</dd></div><div><dt>Address</dt><dd className="checkout-location"><a href={"https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(address)} target="_blank" rel="noreferrer">{address}</a>{restaurant&&<Distance restaurant={restaurant}/>}</dd></div></dl>
      {d&&<ul>{d.contents.map(c=><li key={c}>{c}</li>)}</ul>}
      {!practice&&d?.restaurantPhone&&d.supportPhone&&<nav className="customer-pass-links" aria-label="Pickup help">
        <a href={"https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(d.address)} target="_blank" rel="noreferrer">Directions</a>
        <a href={"tel:"+d.restaurantPhone}>Call restaurant</a><a href={"sms:"+d.supportPhone+(receipt.reference?"?body="+encodeURIComponent("HelloDrop test order "+receipt.reference):"")}>Text HelloDrop</a>
      </nav>}
      {receipt.reference&&<b>Order {receipt.reference}</b>}
      {!practice&&receipt.version&&receipt.pickupCode&&receipt.reference&&!receipt.used&&!receipt.expired&&receipt.name&&
        <SavePass key={receipt.code} version={receipt.version} code={receipt.code}/>}
      {!practice&&dropPath&&!receipt.used&&!receipt.expired&&<div className="customer-pass-share"><button type="button" className="p1b-small" onClick={()=>void shareDrop()}>Share Drop</button><span role="status">{shareStatus}</span></div>}
      {receipt.customerCancellationLimited&&!receipt.used&&<small>2-cancellation limit reached for this number on this Drop. Your paid pass stays valid.</small>}
      {receipt.customerCancellationClosed&&!receipt.used&&<small>Claims closed. No refund after claims close or for no-shows.</small>}
      {!practice&&cancel&&onCancel&&!receipt.used&&!receipt.expired&&<div className="p1b-details">
        <small>Cancel before {new Date(cancel.closesAt).toLocaleString("en-US",{timeZone:offer.zone})} CT for a full refund including tax. No refund after claims close or for no-shows.</small>
        {confirmCancel?<div role="group" aria-label="Confirm test cancellation" style={{display:"grid",gap:12}}><p>Cancel this test order and its {dineIn?"pass":"pickup pass"}? Simulated refund: ${(cancel.total/100).toFixed(2)} (includes ${(cancel.tax/100).toFixed(2)} tax).</p><button type="button" className="p1b-small" disabled={busy} onClick={()=>onCancel(cancel)}>Confirm cancellation</button> <button type="button" className="p1b-small" disabled={busy} onClick={()=>setConfirmCancel(false)}>Keep order</button></div>:<button type="button" className="p1b-small" disabled={busy} onClick={()=>setConfirmCancel(true)}>Cancel test order</button>}
      </div>}
      <small>{practice?"Practice. No real charge or food.":"Staging sample · test address and contacts only"}</small>
      {!practice&&!receipt.used&&!receipt.expired&&<small>Staff can also find your order by phone.</small>}
    </div>
  </section>;
}
function PaidAlerts({lastFour}:{lastFour:string}){
  const {joined}=useDevice();
  const [saved,setSaved]=useState(false);
  return saved?<p role="status">{successText}</p>:joined?null:<AlertForm surface="purchased" afterPass={lastFour} onSave={()=>setSaved(true)}/>;
}
export function Checkout({poster,restaurant,dropPath}:{poster?:string;restaurant?:RestaurantSlide["restaurant"];dropPath?:string}={}){
  const {studio,simulated:pilot,offer,stock,pickup,busy,saving,notice,update}=useContext(Reservation)!;
  const simulated=pilot&&!offer?.stripe;
  const [units,setUnits]=useState(1);
  const max=offer?Math.min(offer.limit,offer.free):0;
  const count=Math.max(1,Math.min(max,units));
  useEffect(()=>{setUnits(count);},[count]);
  const hold=offer?.own;
  const [again,setAgain]=useState<string>();
  const repeating=!!again&&offer?.receipt?.used&&offer.receipt.code===again;
  const receipt=repeating?undefined:offer?.receipt;
  const total=(n:number)=>offer?.prices?.[n-1]?.total??n*(offer?.cents??0);
  const money=(n:number)=>"$"+(n/100).toFixed(2);
  const breakdown=(n:number)=>offer?.stripe&&offer.taxMode&&offer.prices?.[n-1]
    ?paymentLine(n,offer.cents,offer.taxMode,offer.prices[n-1]):null;
  const fulfillmentSummary=offer&&<div className="checkout-fulfillment">
      <div className="checkout-location"><div><strong>{serving(offer.dineIn).window} {pickup} CT</strong>
      {offer.details?.address&&<a href={"https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(offer.details.address)} target="_blank" rel="noreferrer">{offer.details.address}</a>}</div>{restaurant&&<Distance restaurant={restaurant}/>}</div>
      {offer.dineIn&&<p>{offer.feeds?guests(offer.feeds*(hold?.units??count))+". ":""}{seatingLine}</p>}
    </div>;
  if(offer?.rehearsal&&receipt)return <div className="p1b-details paid-checkout">
    <PickupPass key={receipt.code} offer={offer} receipt={receipt} busy={busy} onCancel={target=>void update({cancel:target})} restaurant={receipt.version===offer.version?restaurant:undefined} dropPath={receipt.version===offer.version?dropPath:undefined}/>
    <CustomerRefunds records={offer.customerCancellations}/>
    {studio&&!receipt.used&&!receipt.expired&&!offer.problem&&receipt.lastFour&&<>
      {receipt.alertTicked&&<p role="status">We couldn’t verify your Alerts signup. Your order is unaffected.</p>}
      <PaidAlerts key={receipt.code} lastFour={receipt.lastFour}/>
    </>}
    {offer.stripe&&<p>Stripe test payment · No real charge</p>}
    {offer.stripe&&receipt.used&&!offer.closed&&offer.free>0&&<button type="button" className="p1b-action trial-cta"
      disabled={busy} onClick={()=>{setUnits(1);setAgain(receipt.code);}}>Claim again</button>}
    {!offer.stripe&&<><button type="button" className="p1b-small" disabled={busy} onClick={()=>void update("reset")}>Reset my test order</button>
    <small>Start another test without deleting or cancelling this pass.</small></>}
    {studio&&offer.passSms&&!receipt.used&&!receipt.expired&&<details>
      <summary><span style={{display:"inline-flex",alignItems:"center",gap:6}}><LogoIcon size={24}/>Text preview · Nothing sent</span></summary>
      <p data-testid="buyer-text-preview">{offer.passSms}</p>
    </details>}
    {notice&&<p role="alert">{notice}</p>}
  </div>;
  return <div className="p1b-details">
    <CustomerRefunds records={offer?.customerCancellations}/>
    {(!offer||receipt||hold||offer.problem||offer.closed||max<=0)&&<CheckoutSummary name={offer?.name??(studio?"Studio Drop":"Biryani Family Tray")} poster={poster} feeds={offer?.feeds} stock={offer?stock:undefined}/>}
    <p className="p1b-muted">{simulated?"Simulated payment":"Stripe test mode"} · {offer?.dineIn?"No real charge or seating":"No real charge or pickup"}</p>
    {(receipt||hold)&&fulfillmentSummary}
    {offer&&receipt?<div className="p1b-details" role="status">
      <strong>Already paid · {receipt.units} × {wholeDollars(offer.cents)} · {money(offer.cents*receipt.units)}</strong>
      {receipt.used?<><strong>{serving(offer.dineIn).used} · {new Date(receipt.used).toLocaleString("en-US",{timeZone:"America/Chicago"})} CT</strong>
      {pilot&&!offer.closed&&offer.free>0&&<button type="button" className="p1b-action trial-cta"
        disabled={busy} onClick={()=>{setUnits(1);setAgain(receipt.code);}}>Claim again</button>}</>:<>
      <span>{offer.dineIn?"Dine in · Show this pass when you arrive.":"Restaurant pickup · Show this pass at the counter."}</span>
      <PassQr src={receipt.qr} alt="Pickup QR code" size={240}/>
      <strong style={{textAlign:"center"}}>Pass code {receipt.code}</strong></>}
    </div>:offer?.problem?<p role="alert">We couldn’t confirm this payment. Please don’t pay again.</p>:
      offer&&hold?<div className="p1b-details">
        <strong>{breakdown(hold.units)??<>{hold.units} × {wholeDollars(offer.cents)} · {money(total(hold.units))}</>}</strong>
        <p role="status">{simulated?"Simulated payment · No card needed":"Checking your payment…"}</p>
        {!hold.pending&&<button type="button" className="p1b-action trial-cta" disabled={busy} onClick={()=>void update("resume")}>{simulated?"Confirm test payment · "+money(total(hold.units)):"Continue to Stripe"}</button>}
      </div>:offer?.closed?<p>{simulated?"Claims are paused.":"This test has ended."}</p>:
      offer&&max>0?<form className="p1b-details" style={studio&&pilot?{gap:5}:undefined} autoComplete="off" onSubmit={event=>{
        event.preventDefault();
        const form=new FormData(event.currentTarget);
        if(!busy)void update({units:count,previous:repeating?again:undefined,phone:String(form.get("phone"))});
      }}>
        <div className="checkout-top-card"><CheckoutSummary name={offer.name??"Studio Drop"} poster={poster} feeds={offer.feeds} stock={stock}><p className="checkout-seller">{offer.seller} · {offer.details?.city??"Prosper"}</p><CheckoutQuantity count={count} max={max} disabled={saving} onChange={setUnits}/></CheckoutSummary>
        {fulfillmentSummary}</div>
        <div className="checkout-phone-card"><label>Mobile number<input name="phone" type="tel" inputMode="tel" autoComplete="tel"
          onFocus={event=>{const field=event.currentTarget;requestAnimationFrame(()=>field.scrollIntoView({block:"center"}));}} required maxLength={24} disabled={saving}
          aria-describedby="fictional" placeholder="202-555-0100" defaultValue="202-555-0100"
          style={{display:"block",boxSizing:"border-box",width:"100%",fontSize:16,border:"1px solid #d8d1cc",borderRadius:13,padding:9,marginTop:3}}/></label>
        <small>For your order and pickup. No account needed.</small>
        <small id="fictional">Test numbers only · 202-555-0100 to 0199{studio&&offer.prices?", 214-555-0100 to 0199 or 972-555-0100 to 0199":""}</small></div>
        {offer.customerCancellations&&<small>{testRefundCopy}</small>}
        {simulated&&offer.unit&&Number.isFinite(offer.holdMinutes)&&<small>We hold your {offer.unit} for {offer.holdMinutes} minutes while you pay.</small>}
        {breakdown(count)&&<small>{breakdown(count)}</small>}
        {offer.stripe&&<small className="checkout-card-method">Card</small>}
        <div data-testid="checkout-total-pay" style={studio&&pilot?{
          position:"sticky",bottom:0,zIndex:1,background:"#fff",padding:"8px 0 max(6px, env(safe-area-inset-bottom))",
          borderTop:"1px solid #d8d1cc",display:"grid",gap:6
        }:{display:"contents"}}>
          <div className="checkout-total-row"><strong className="checkout-total">Total {money(total(count))}</strong><small>{offer.taxMode==="added"?"Includes "+money(offer.prices![count-1].tax)+" tax":studio?"Tax included":"No fees"}</small></div>
          <small>{simulated?"Test order only. No payment will be collected.":offer.stripe?"Use Stripe test details only. No real card.":offer.dineIn?"Pay now. Eat at the restaurant. No refunds for no-shows.":"Pay now. Pick up at the restaurant. No refunds for no-shows."}</small>
          <button className="p1b-action trial-cta" disabled={busy}>{saving?simulated?"Starting checkout…":"Opening Stripe…":"Pay "+money(total(count))}</button>
        </div>
      </form>:<button className="p1b-action trial-cta" disabled={busy} onClick={()=>void update()}>Check again</button>}
    {offer?.rehearsal&&!!offer.previousPasses?.length&&<details><summary>Previous test passes</summary>{offer.previousPasses.map(p=><PickupPass key={p.code} offer={offer} receipt={p} busy={busy} onCancel={target=>void update({cancel:target})}/>)}{(offer.previousPage??0)>0&&<button type="button" disabled={busy} onClick={()=>void update(undefined,(offer.previousPage??0)-1)}>Newer passes</button>}{offer.previousHasMore&&<button type="button" disabled={busy} onClick={()=>void update(undefined,(offer.previousPage??0)+1)}>Older passes</button>}</details>}
    {notice&&<p role="alert">{notice}</p>}
  </div>;
}
