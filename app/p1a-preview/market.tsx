"use client";
import {MoreInfoBody,MoreInfoPhoto,MoreInfoTotal} from "./more-info";
import {AlertCorner,AlertProvider,AlertSection,CustomerHeader,HomeMark} from "../alerts/forms";
import {openAlternative,fulfillment,type Situation} from "../../lib/alerts/placement";
import {useEffect,useRef,useState,useLayoutEffect} from "react";
import type {SlideDrop} from "../../lib/feed/model";
import {marketCardKey,packHref,packLabels,type MarketCard} from "../../lib/feed/market-packs";
import {pickupSlotText,wholeDollars,type FaceSettings} from "../../lib/feed/face";
import {claimPrice,Checkout,CustomerRefunds,PickupPass,Reservation,Reserve,useReservation} from "./reservation";
import {DropClock,OpeningClock} from "./drop-clock";
import {SheetLogo} from "../logo-lockup";
import {withDate} from "../../lib/feed/near-date";
import {OfferFace} from "./offer-face";

import "./face.css";
import {AREA_COOKIE} from "../../lib/feed/sheets";
import {cities} from "../../lib/feed/locations";
import {DirectoryHeader} from "./directory";
import {directory,dish,segment} from "../../lib/feed/directory";
import {MarketGuide} from "./market-guide";

export function PassesOnly({run}:{run:string}){
  const r=useReservation(true,()=>{},true,true,run)!;
  const {offer}=r;
  return <main className="passes-page">
    <CustomerHeader pass={!!(offer?.receipt||offer?.previousPasses?.length||offer?.customerCancellations?.length)}/><a href="/">Back to Drops</a><h1>My passes</h1>
    {!offer?<p>{r.notice||"Checking passes…"}</p>:<>
      {offer.receipt&&<PickupPass key={offer.receipt.code} offer={offer} receipt={offer.receipt} busy={r.busy} onCancel={target=>void r.update({cancel:target})}/>}
      <CustomerRefunds records={offer.customerCancellations}/>
      {r.notice&&<p role="status">{r.notice}</p>}
      {!offer.receipt&&!offer.previousPasses?.length&&!offer.customerCancellations?.length&&<EmptyPasses/>}
      {offer.previousPasses?.map(p=><PickupPass key={p.code} offer={offer} receipt={p} busy={r.busy} onCancel={target=>void r.update({cancel:target})}/>)}
      {!!offer.previousPage&&<button disabled={r.busy} onClick={()=>void r.update(undefined,offer.previousPage!-1)}>Newer passes</button>}
      {offer.previousHasMore&&<button disabled={r.busy} onClick={()=>void r.update(undefined,(offer.previousPage??0)+1)}>Older passes</button>}
    </>}
  </main>;
}
export function EmptyPasses(){
  return <><p>Bought in Instagram? Open your saved pass link, or give your phone number at the restaurant.</p><AlertSection kind="passes"/></>;
}
type Props={inactive?:string;sample?:boolean;browseCity?:string;friendly?:boolean;joined?:boolean;city?:string;problem?:"gone"|"failed";hasPass?:boolean;cards:MarketCard[];direct:boolean;settings:FaceSettings;catalog?:boolean;sourceTag?:string};
const cancellationPublished=false;
const memory="hd-market-position";
// The same exact link opens the food page. This opens its More info view.
const infoHref=(path:string)=>path+(path.includes("?")?"&":"?")+"info=1";
const cityHref=(card:MarketCard)=>cities.some(c=>c.slug===card.area.slug)?"/"+card.area.slug:"/";
// The Drop a card opens on, so a neighbor never flashes another dish.
const opening=(card:MarketCard)=>card.drops.find(d=>d.run.id===card.selectedRun)??card.drops[0];
export function Market(props:Props){
  return <AlertProvider joined={props.joined} pass={props.hasPass}><MarketContent {...props}/></AlertProvider>;
}
function MarketContent({inactive,sample,browseCity,friendly,cards,direct,settings,hasPass=false,city,problem,joined,catalog,sourceTag}:Props){
  const [received,record]=useState(false);
  const passes=sample?<strong>Sample · View only</strong>:<AlertCorner hasPass={hasPass||received}/>;
  const place=inactive||problem==="gone"?cities.find(c=>c.name===browseCity):undefined;
  if(inactive)return <main className="alerts-page"><CustomerHeader/><h1>{inactive}</h1><p>No Drops right now</p><AlertSection kind="closed" hideMessage/>{place&&<a href={"/"+place.slug}>See Drops in {place.name}</a>}</main>;
  if(problem)return <main className="alerts-page"><CustomerHeader/><AlertSection kind={problem}/>{place&&<a href={"/"+place.slug}>See more Drops in {place.name}</a>}</main>;
  return <Feed {...{sample,browseCity,friendly,passes,direct,cards,settings,city,record,joined,catalog,sourceTag}}/>;
}
function Feed({sample,browseCity,friendly,passes,direct,cards:input,settings,city,record,joined,catalog,sourceTag}:Props&{passes:React.ReactNode;record:(value:boolean)=>void}){

  const cards=direct?input:directory(input);
  const tags=[...new Set(cards.map(s=>s.cuisine.label||"Other"))];
  const [tag,choose]=useState("All");
  const [id,select]=useState("");

  const track=useRef<HTMLDivElement>(null);
  const gesture=useRef<{x:number;y:number;delta:number;id:number}|null>(null);
  const settling=useRef(false);
  const suppressClick=useRef(false);
  const finish=useRef<number|undefined>(undefined);
  useEffect(()=>()=>clearTimeout(finish.current),[]);
  const visible=cards.filter(s=>direct||tag==="All"||(s.cuisine.label||"Other")===tag);
  const index=Math.max(0,visible.findIndex(s=>marketCardKey(s)===id));
  const card=visible[index],many=visible.length>1;
  useLayoutEffect(()=>{
    if(direct||sample)return;
    try{
      const saved=JSON.parse(sessionStorage.getItem(memory)??"null");

      // Never come back to an empty tab while another Drop is open.
      if(saved&&cards.some(s=>marketCardKey(s)===saved.id)){
        choose(tags.length>1&&tags.includes(saved.tag)?saved.tag:"All");select(saved.id);
      }else{choose("All");select("");}
    }catch{/* Browsing still works with storage disabled. */}
  },[input,direct,sample]);
  function move(to:number,cuisine=tag){
    const next=cards.filter(s=>cuisine==="All"||(s.cuisine.label||"Other")===cuisine)[to];
    if(!next&&cuisine===tag)return;
    const nextId=next?marketCardKey(next):"";

    select(nextId);choose(cuisine);
    if(sample)return;
    try{sessionStorage.setItem(memory,JSON.stringify({tag:cuisine,id:nextId}));}catch{}
  }
  // Only the selected slide mounts a player or binds a checkout. Its
  // neighbors are inert covers while the finger moves the track.
  function settle(direction:number){
    const rail=track.current;
    gesture.current=null;
    if(!rail||settling.current)return;
    const step=visible[index+direction]?direction:0;
    const complete=()=>{
      clearTimeout(finish.current);
      delete rail.dataset.moving;
      rail.ontransitionend=null;
      rail.style.transition="none";
      rail.style.transform="translate3d(0,0,0)";
      if(step)move(index+step);
      settling.current=false;
    };
    if(matchMedia("(prefers-reduced-motion: reduce)").matches){complete();return;}
    settling.current=true;
    rail.dataset.moving="";
    rail.style.transition="transform 200ms cubic-bezier(.22,.61,.36,1)";
    rail.style.transform="translate3d("+(-100*step)+"%,0,0)";
    rail.ontransitionend=e=>{if(e.target===rail&&e.propertyName==="transform")complete();};
    finish.current=window.setTimeout(complete,240);
  }
  if(friendly&&card)return <main className="market-hero">
    <div className="market-frame restaurant-view">
      <div className="market-toolbar"><HomeMark/>{passes}</div>
      <div className="market-window"><Published key={marketCardKey(card)} card={card} direct={false} friendly onPass={record} settings={settings} catalog={catalog} sourceTag={sourceTag}/></div>
      <a className="dir-return" href={cityHref(card)}>{cityHref(card)==="/"? "See more Drops":"See more Drops in "+card.area.name} ›</a>
    </div>
  </main>;
  if(direct&&card)return <main className="market-detail">
    <div><HomeMark size={64}/><a href={cityHref(card)} aria-label="Back to Drops">Back to Drops</a>{passes}</div>
    <Published key={marketCardKey(card)} card={card} onPass={record} direct settings={settings} catalog={catalog} sourceTag={sourceTag}/>
  </main>;
  if(!cards.length&&browseCity)return <main className="alerts-page"><CustomerHeader/><h1>No Drops in {browseCity} yet</h1><details><summary>Choose another city</summary>{cities.map(c=><p key={c.slug}><a href={"/"+c.slug} onClick={()=>{document.cookie=AREA_COOKIE+"="+c.slug+"; Path=/; Max-Age=2592000; SameSite=Lax";}}>{c.name}</a></p>)}</details><AlertSection kind="empty"/></main>;
  if(!cards.length)return <MarketGuide staging={settings.customerRehearsal} passes={passes} signup={<AlertSection kind="empty"/>}/>;
  const neighbor=visible[index+1]??visible[index-1];
  return <MarketGuide staging={settings.customerRehearsal} signup={sample?null:<div id="after-drops">{card?<AlertSection kind="homepage"/>:<AlertSection kind="empty_tab" all={()=>move(0,"All")}/>}</div>} hero={<div className="market-hero">
    {city&&<AlertCorner city={city}/>}
    <div className="market-frame" data-empty={!card} role="region" aria-label="Published Drops"
      onPointerDown={e=>{
        suppressClick.current=false;
        if(!e.isPrimary){if(gesture.current)settle(0);return;}
        if(!many||settling.current||e.pointerType==="mouse"||!(e.target instanceof Element)
          ||e.target.closest("dialog,.market-index,.market-toolbar,.market-packs"))return;
        gesture.current={x:e.clientX,y:e.clientY,delta:0,id:e.pointerId};
      }}
      onPointerMove={e=>{
        const p=gesture.current,rail=track.current;
        if(!p||p.id!==e.pointerId||!rail)return;
        const dx=e.clientX-p.x,dy=e.clientY-p.y;
        if(!suppressClick.current){
          if(Math.max(Math.abs(dx),Math.abs(dy))<7)return;
          if(Math.abs(dx)<Math.abs(dy)*1.35){gesture.current=null;return;}
          e.currentTarget.setPointerCapture(e.pointerId);
          suppressClick.current=true;
        }
        p.delta=Math.min(index>0?rail.clientWidth:0,Math.max(index<visible.length-1?-rail.clientWidth:0,dx));
        if(!matchMedia("(prefers-reduced-motion: reduce)").matches){
          rail.dataset.moving="";
          rail.style.transition="none";
          rail.style.transform="translate3d("+p.delta+"px,0,0)";
        }
      }}
      onPointerUp={e=>{
        const p=gesture.current;
        if(p&&p.id===e.pointerId){
          if(suppressClick.current)settle(Math.abs(p.delta)>45?-Math.sign(p.delta):0);
          else gesture.current=null;
        }
      }}
      onPointerCancel={()=>{if(gesture.current)settle(0);}}
      onClickCapture={e=>{
        if(e.detail&&(suppressClick.current||settling.current)){
          suppressClick.current=false;e.preventDefault();e.stopPropagation();
        }
      }}>
      <DirectoryHeader sample={sample} city={browseCity??cards[0].area.name} visible={visible} index={index} tags={tags} tag={tag} passes={passes}
        move={(i,t)=>{if(!settling.current)move(i,t);}}/>
      <div className="market-window"><div className="market-track" ref={track}>
        {many&&[-1,1].map(step=>{
          const other=visible[index+step]&&opening(visible[index+step]).run;
          return other?<div key={step} className="market-neighbor" aria-hidden style={{left:step*100+"%"}}>
            <img className="market-art" alt="" src={other.poster_url}/>
          </div>:null;
        })}
        {card?<Published sample={sample} key={marketCardKey(card)} card={card} onPass={record} direct={false} settings={settings} catalog={catalog} sourceTag={sourceTag}/>:
          <h1 className="market-empty">{tag}</h1>}
      </div></div>
      {many&&<>
        <img className="market-edge" data-last={!visible[index+1]} src={opening(neighbor).run.poster_url} alt=""/>
        <div className="market-index">
          {visible.map((s,i)=><button key={marketCardKey(s)} aria-label={"Drop "+(i+1)+" of "+visible.length}
            aria-current={i===index} onClick={()=>move(i)}/>)}

        </div>
        <button className="market-prev" aria-label="Previous Drop" disabled={!index} onClick={()=>settle(-1)}>‹</button>
        <button className="market-next" aria-label="Next Drop" disabled={index===visible.length-1} onClick={()=>settle(1)}>›</button>
      </>}
    </div>
  </div>}/>;
}

export function Film({src,poster,covered}:{src:string|null;poster:string;covered:boolean}){
  const video=useRef<HTMLVideoElement>(null);
  const [sound,audible]=useState(false);
  const [playing,show]=useState(false);
  const art=useRef<HTMLImageElement>(null);
  const [loadedPoster,loaded]=useState("");
  useEffect(()=>{if(art.current?.complete)loaded(poster);},[poster]);
  const ready=loadedPoster===poster;
  const [failed,fail]=useState(false);
  useEffect(()=>{
    const v=video.current;
    if(!v||failed)return;
    let visible=false;
    const sync=()=>{
      if(covered||document.hidden||!visible)v.pause();
      else if(!matchMedia("(prefers-reduced-motion: reduce)").matches)void v.play().catch(()=>show(false));
    };
    const observer=new IntersectionObserver(([entry])=>{visible=entry.intersectionRatio>=.5;sync();},{threshold:.5});
    observer.observe(v);document.addEventListener("visibilitychange",sync);
    return ()=>{observer.disconnect();document.removeEventListener("visibilitychange",sync);v.pause();};
  },[covered,failed,ready,src]);
  return <>
    <img className="market-art" alt="" fetchPriority="high" src={poster}
      ref={art} onLoad={()=>loaded(poster)} onError={()=>loaded(poster)}/>
    {src&&ready&&!failed&&<>
      <video className="market-art" preload="none" style={{opacity:playing?1:0}} ref={video} src={src} poster={poster} muted={!sound} playsInline loop
        onPlaying={()=>show(true)} onPause={()=>show(false)} onError={()=>{show(false);fail(true);}}/>
      <button className="market-audio" aria-label={sound?"Mute video":"Play with sound"} onClick={()=>{
        const v=video.current;if(!v)return;
        v.muted=sound;audible(!sound);void v.play().catch(()=>audible(false));
      }}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
        <path d="M3 9h4l5-4v14l-5-4H3z"/><path d={sound?"M16 8q4 4 0 8M19 5q7 7 0 14":"M16 9l6 6m-6 0 6-6"}/>
      </svg></button>
    </>}
  </>;
}
type PublishedProps={sample?:boolean;friendly?:boolean;onPass?:(yes:boolean)=>void;card:MarketCard;direct:boolean;settings:FaceSettings;catalog?:boolean;sourceTag?:string};
export function Published(props:PublishedProps){
  const {card,direct,sourceTag}=props;
  const [selected,select]=useState(card.selectedRun??card.drops[0].run.id);
  const entry=card.drops.find(d=>d.run.id===selected)??card.drops.find(d=>d.run.id===card.selectedRun)??card.drops[0];
  const labels=packLabels(card.drops,card.area.time_zone);
  const packRail=useRef<HTMLElement>(null);
  const restorePackFocus=useRef(false);
  useLayoutEffect(()=>{
    const rail=packRail.current,button=rail?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if(!rail||!button)return;
    if(restorePackFocus.current){button.focus({preventScroll:true});restorePackFocus.current=false;}
    const a=rail.getBoundingClientRect(),b=button.getBoundingClientRect();
    if(b.left<a.left)rail.scrollLeft+=b.left-a.left;
    else if(b.right>a.right)rail.scrollLeft+=b.right-a.right;
  },[entry.run.id]);
  function switchPack(pack:SlideDrop,focus:boolean){
    if(pack.run.id===entry.run.id)return;
    restorePackFocus.current=focus;
    if(props.friendly){
      const slug=dish(pack);
      // A creator link keeps its exact address, and so its credit.
      const path=slug&&segment(card.restaurant.name)&&cities.some(c=>c.slug===card.area.slug)&&!sourceTag&&card.drops.filter(d=>dish(d)===slug).length===1?
        "/"+card.area.slug+"/"+segment(card.restaurant.name)+"/"+slug:packHref(card.area.slug,pack.drop.slug,sourceTag);
      history.replaceState(history.state,"",path);
    }else if(direct){
      const path=packHref(card.area.slug,pack.drop.slug,sourceTag);
      history.replaceState(history.state,"",new URLSearchParams(location.search).get("info")==="1"?infoHref(path):path);
    }
    select(pack.run.id);
  }
  const tabs=card.drops.length>1?<nav ref={packRail} className="market-packs" aria-label="Choose a pack" data-testid="pack-tabs">
    {card.drops.map((pack,i)=><button key={pack.run.id} type="button" aria-pressed={pack.run.id===entry.run.id}
      aria-label={pack.run.name+" · "+card.restaurant.name+" · "+card.area.name+" · "+wholeDollars(pack.run.price_cents)}
      onClick={event=>switchPack(pack,document.activeElement===event.currentTarget)}>{labels[i]}</button>)}
  </nav>:null;
  if(props.sample)return <OfferFace run={entry.run} seller={card.restaurant.name} area={card.area.name} tabs={tabs}
    film={<img className="market-art" src={entry.run.poster_url} alt=""/>} price={wholeDollars(entry.run.price_cents)}
    pickup="Sample pickup" stock="Sample only" left={false}>
    <button type="button" className="p1a-button trial-cta" disabled>Sample · Claim unavailable</button>
  </OfferFace>;
  return <PublishedPack switchTo={id=>{const pack=card.drops.find(d=>d.run.id===id);if(pack)switchPack(pack,true);}} key={entry.run.id} {...props} entry={entry} tabs={tabs}/>;
}
function PublishedPack({switchTo,card,direct,friendly,settings,onPass,entry,catalog,sourceTag,tabs}:PublishedProps&{switchTo:(id:string)=>void;entry:SlideDrop;tabs:React.ReactNode}){
  const run=entry.run;
  const [covered,cover]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null);
  const show=()=>{dialog.current?.showModal();cover(true);};
  useEffect(()=>{
    const viewport=window.visualViewport;
    if(!viewport||!covered)return;
    const fit=()=>{
      const sheet=dialog.current;
      if(!sheet)return;
      sheet.style.setProperty("--available-height",viewport.height+"px");
      const active=document.activeElement;
      if(active instanceof HTMLInputElement&&sheet.contains(active)){
        sheet.style.marginTop=viewport.offsetTop+"px";
        active.scrollIntoView({block:"center"});
      }else sheet.style.removeProperty("margin-top");
    };
    fit();viewport.addEventListener("resize",fit);
    return ()=>viewport.removeEventListener("resize",fit);
  },[covered]);
  const reservation=useReservation(true,show,true,true,run.id,catalog?sourceTag??"":undefined)!;
  const {offer}=reservation;
  useEffect(()=>{
    if(offer?.receipt||offer?.previousPasses?.length)onPass?.(true);
  },[offer,onPass]);
  useEffect(()=>{if((direct||friendly)&&!run.openingWindow&&location.hash==="#checkout")show();},[direct,friendly]);
  const [editing,edit]=useState(false);
  const available=!!claimPrice(offer);
  const scheduled=!catalog&&!offer?.stripe&&!offer?.receipt&&!offer?.own&&!offer?.problem&&
    (!offer?run.openingWindow:offer.closed&&!offer.stopped&&!offer.soldOut?offer.openingWindow:undefined);
  const initial=(run as typeof run & {initialAvailability?:Situation}).initialAvailability??"open";
  const state:Situation=!offer?initial:offer.own||offer.receipt||offer.problem?"open":offer.stopped?"stopped":offer.soldOut?"sold_out":offer.closed?"closed":!offer.free?"held":"open";
  const unavailable=state!=="open";
  const [started,remember]=useState<Situation>();
  const formKind:Situation=scheduled?"homepage":state;
  const alternative=openAlternative(state,entry.run.id,card.drops.map(d=>d.run),Date.now());
  const stateForForm=editing&&started?started:formKind;
  const pickup=offer?withDate(reservation.pickup,Date.parse(offer.pickupStart),Date.now(),offer.zone):scheduled?pickupSlotText(Date.parse(run.use_starts_at),Date.parse(run.use_ends_at),card.area.time_zone):reservation.pickup;
  const total=offer?.prices?.[0]?.total;
  return <Reservation.Provider value={reservation}>
    {direct?<article className="market-offer direct-more-info">
      <MoreInfoPhoto src={run.poster_url} clock={scheduled?<OpeningClock evidence={scheduled} sampledAt={offer?.sampledAt} zone={card.area.time_zone}/>:<DropClock compact entry={entry} settings={settings} zone={card.area.time_zone}/>}/>
      {tabs}
      <MoreInfoBody run={run} restaurant={{...card.restaurant,address:offer?.details?.address??card.restaurant.address}} area={card.area.name} pickup={pickup} stock={scheduled?"Coming soon":reservation.stock} feeds={offer?.feeds}/>
      {(scheduled||unavailable&&!(editing&&available))&&<MoreInfoTotal total={total!==undefined?"$"+(total/100).toFixed(2)+" total with tax":"Price $"+((offer?.cents??run.price_cents)/100).toFixed(2)} limit={offer?.limit??run.max_units_per_phone}/>}
      {scheduled?<p className="more-info-total">Practice Drop</p>:(!unavailable||editing&&available)&&<div className="more-info-footer">{editing&&available&&<p role="status">A tray just opened</p>}<Reserve details/><MoreInfoTotal total={total!==undefined?"$"+(total/100).toFixed(2)+" total with tax":undefined} limit={offer?.limit??run.max_units_per_phone}/></div>}
    </article>:<OfferFace run={run} seller={card.restaurant.name} area={card.area.name}
      tabs={tabs}
      film={<Film src={run.video_url} poster={run.poster_url} covered={covered}/>}
      price={direct||!claimPrice(offer)?wholeDollars(offer?.cents??run.price_cents):undefined}
      pickup={fulfillment(run.format).window+" "+pickup} stock={scheduled?"Coming soon":reservation.stock} left={!scheduled&&!!offer?.free}
      details={!direct&&<a href={infoHref(packHref(card.area.slug,entry.drop.slug,sourceTag))} className="market-more">More info</a>}
      clock={scheduled?<OpeningClock evidence={scheduled} sampledAt={offer?.sampledAt} zone={card.area.time_zone}/>:<DropClock entry={entry} settings={settings} zone={card.area.time_zone}/>}>
      {scheduled?<p>Practice Drop</p>:!direct||!unavailable||editing&&available?<>{editing&&available&&<p role="status">A tray just opened</p>}<Reserve/></>:null}
      {/* Off until founder approval, published refund terms and a monitored pass address. */}
      {!direct&&cancellationPublished&&<p>Free cancellation until orders close. <a href="/terms">Terms</a></p>}
    </OfferFace>}
    {(direct||friendly)&&alternative&&<button type="button" className="p1a-button" onClick={()=>switchTo(alternative.id)}>See {alternative.name} · Open now</button>}
    {(direct||friendly)&&(!offer?.problem&&!offer?.receipt&&!offer?.own)&&(!!scheduled||unavailable||editing)&&
      <AlertSection kind={stateForForm} hideMessage={editing&&available} onEdit={value=>{edit(value);if(value)remember(stateForForm);}}/>}
    <dialog ref={dialog} aria-label="Checkout" onClose={()=>cover(false)}
      className="market-checkout">
      <div className="checkout-header"><SheetLogo/>{!scheduled&&!unavailable&&!offer?.receipt&&!offer?.own&&<div className="checkout-clock"><DropClock compact entry={entry} settings={settings} zone={card.area.time_zone}/></div>}<button className="p1b-small checkout-close" aria-label="Close" onClick={()=>dialog.current?.close()}>×</button></div><Checkout poster={run.poster_url} restaurant={card.restaurant} dropPath={packHref(card.area.slug,entry.drop.slug)}/>
    </dialog>
  </Reservation.Provider>;
}
