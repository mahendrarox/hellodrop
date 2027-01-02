"use client";
import {maxPriceDollars,maxStockUnits} from "../../../../lib/drops/limits";
import {brandRed} from "../../../../lib/brand";
import {privatePath} from "../../../../lib/drops/private-path";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {vagueContents} from "../../../../lib/drops/story";
import {occasionError} from "../../../../lib/drops/occasion";
import {usePublicationMode} from "../publication-mode";
import { Approval } from "./approval";
import type {Saved} from "../../../../lib/drops/studio-db";
import {validTrial} from "../../../../lib/drops/studio-trial";
import { Customer } from "./customer";
import { Money } from "./money";
import {uploadLimitMB} from "../../../../lib/drops/upload-limit";
import { upload } from "./upload";
import { CopyLink,useDraft,mediaUrl } from "./use-draft";
import { LogoLockup } from "../../../logo-lockup";
import { allergens, issues, latestCutoff, priceFor, toggle, type Draft } from "../../../../lib/drops/setup";
import {seatingLine} from "../../../../lib/drops/dine-in";
import s from "./setup.module.css";

const steps=["What you are selling","How it is sold","How they get it","Money"];
const dollars=(cents:number)=>"$"+(cents/100).toFixed(2);
const when=(ms:number)=>new Date(ms).toLocaleString("en-US",{timeZone:"America/Chicago",month:"short",day:"numeric",hour:"numeric",minute:"2-digit",timeZoneName:"short"});
type TextKey = Exclude<keyof Draft,"restaurantPin"|"contains"|"mode"|"remitter"|"format">;

function TestLink({saved}:{saved:Saved}){
  const [now,tick]=useState(Date.now);
  useEffect(()=>{
    const refresh=()=>tick(Date.now());
    const timer=setInterval(refresh,1000);
    window.addEventListener("pageshow",refresh);
    return ()=>{clearInterval(timer);window.removeEventListener("pageshow",refresh);};
  },[]);
  return validTrial(saved,now)?<a style={{display:"block",background:brandRed,color:"white",textAlign:"center",padding:15,borderRadius:14,fontWeight:750,textDecoration:"none"}} href={"?draft="+saved.id+"&test="+saved.revision}>Test Claim and pickup · v{saved.revision}</a>:null;
}

export function Setup({hosted=false,publishing,target,practice=false}:{target?:string;hosted?:boolean;publishing:boolean;practice?:boolean}) {
  const {draft:d,state,saved,update,flush,reload,ready,retryLocation}=useDraft(hosted);
  const [customer,showCustomer]=useState(false);
  const [uploading,busy]=useState(false);
  const catalog=usePublicationMode();
  const [fileError,fail]=useState("");
  const [active,open]=useState(0);
  const [tried,mark]=useState<number[]>([]);
  const [now,clock]=useState(0);
  const headings=useRef<(HTMLButtonElement|null)[]>([]);
  const errors=issues(d,now|| (saved?Date.now():0));
  const occasionProblem=occasionError(d);
  const occasionField=useRef<HTMLInputElement>(null);
  const cutoff=latestCutoff(d);
  const q=priceFor(d,1),eatIn=d.format==="dine_in";
  function change(patch:Partial<Draft>) {
    const next={...d,...patch};
    if(next.address!==d.address||next.city!==d.city)delete next.restaurantPin;
    update(next);
    clock(Date.now());
  }
  async function chooseFile(file:File){
    busy(true);
    fail("");
    try { change(await upload(file,uploadLimitMB(hosted))); }
    catch(e){fail(e instanceof Error?e.message:"Upload failed.");}
    finally {busy(false);}
  }
  function jump(i:number) {
    open(i);
    requestAnimationFrame(()=>{
      headings.current[i]?.focus({preventScroll:true});
      headings.current[i]?.scrollIntoView({block:"start"});
    });
  }
  function advance(i:number) {
    const time=Date.now();
    clock(time);
    if(occasionProblem){
      open(0);
      requestAnimationFrame(()=>{
        occasionField.current?.focus({preventScroll:true});
        occasionField.current?.scrollIntoView({block:"center"});
      });
      return;
    }
    const preview=i===3;
    mark(preview?[0,1,2,3]:[...new Set([...tried,i])]);
    const invalid=issues(d,time);
    if(preview){
      const first=invalid.findIndex(Boolean);
      if(first!==-1) jump(first);
      else if(saved){window.scrollTo(0,0);showCustomer(true);}
    } else if(!invalid[i]) jump(i+1);
  }
  function field(key:TextKey,label:string,hint="",type="text",max=80) {
    const numeric=type==="numeric"||type==="decimal";
    return <label>{label}<input type={numeric?"text":type} inputMode={numeric?type:undefined}
      placeholder={hint} maxLength={max} autoComplete={key==="phone"?"off":undefined} value={d[key]} onChange={e=>change({[key]:e.target.value})}/></label>;
  }
  function pay(kind:"new"|"returning"){
    const key=kind==="new"?"newPay":"returningPay";
    const rate=kind==="new"?"newRate":"returningRate";
    return <fieldset><legend>Influencer · {kind} customer</legend>
      <div className={s.segment}>{(["none","fixed","percent"] as const).map(mode=>
        <button key={mode} aria-pressed={d[key]===mode} onClick={()=>{if(mode!==d[key])change({[key]:mode,[rate]:""});}}>{mode==="none"?"None":mode==="fixed"?"Fixed":"Percent"}</button>)}</div>
      {d[key]!=="none"&&field(rate,(kind==="new"?"New":"Returning")+(d[key]==="fixed"?" pay ($ per order)":" pay (% of food)"),"0.00","decimal",8)}
    </fieldset>;
  }
  const summary=[d.name || d.restaurant, d.price && d.stock ? "$"+d.price+" · "+d.stock+" "+d.plural:"",
    d.date && d.start ? d.date+" · "+d.start+" CT":"",d.tax ? d.tax+"% tax "+d.mode:""];
  function card(i:number,children:ReactNode) {
    const expanded=active===i, complete=(tried.includes(i)||state==="saved")&&!errors[i];
    return <section className={s.card}>
      <h2><button type="button" ref={el=>{headings.current[i]=el}} onClick={()=>open(expanded?-1:i)}
        aria-expanded={expanded} aria-controls={"step-"+i}>
        <span className={complete?s.done:s.number} aria-hidden>{complete?"✓":i+1}</span>
        <span>{steps[i]}{!expanded&&summary[i]&&<small>{summary[i]}</small>}</span>
        <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden><path d={expanded?"M4 11l5-5 5 5":"M4 7l5 5 5-5"} stroke="currentColor" strokeWidth="2" fill="none"/></svg>
      </button></h2>
      <div id={"step-"+i} hidden={!expanded} className={s.body}>
        {children}
        {tried.includes(i)&&errors[i]&&errors[i]!==occasionProblem&&<p role="alert">{errors[i]}</p>}
        {i<3&&<button type="button" className={s.next} onClick={()=>advance(i)}>Next: {steps[i+1]} <span aria-hidden>→</span></button>}
      </div>
    </section>;
  }
  if(state==="locked"&&saved)return <section>
    <h1>{saved.draft.name}</h1>
    <p role="alert">This published Drop is locked. No changes were saved. A copy needs new approvals.</p>
    <CopyLink id={saved.id}/><p><a href="/studio/drops">Back to Drops</a></p>
  </section>;
  if(customer&&saved)return <Customer saved={saved} back={()=>showCustomer(false)}/>;
  return <div className={s.screen}>
    <header><div><LogoLockup size={50}/><b>HelloDrop <span>Studio</span></b>
      {uploading||state==="saving"?<span>Saving…</span>:<a href="/studio/drops">All Drops</a>}</div></header>
    <main>
      <div className={s.intro}><h1>Set up a Drop</h1><span>Draft</span></div>
      <p role="status">{state==="saved"?(hosted?"Saved in staging · v":"Saved locally · v")+saved?.revision:state==="saving"?"Saving…":state==="new"?(hosted?"Autosaves to staging":"Autosaves locally as you type"):state==="loading"?"Opening draft…":"Not saved"}</p>
      {saved && state==="saved" && !uploading && !practice && target===saved.id+":"+saved.revision &&
        <TestLink saved={saved}/>}
      {active!==0&&occasionProblem&&<p role="alert">Occasion · {occasionProblem} Changes have not been saved.</p>}
      {state==="conflict"&&<p role="alert">This Drop changed. Your edits have not replaced the newer version. <button onClick={reload}>Discard my edits and reload</button></p>}
      {state==="error"&&<p role="alert">Draft unavailable. <button onClick={ready?flush:reload}>Retry</button></p>}
      <fieldset disabled={!ready||uploading||state==="conflict"||state==="locked"}>
      {card(0,<>
        {field("restaurant","Restaurant","Restaurant name")}
        {hosted&&<label>Cuisine<select value={d.cuisine??""} onChange={e=>change({cuisine:e.target.value==="Indian"?"Indian":""})}>
          <option value="">All only</option><option value="Indian">Indian</option>
        </select></label>}
        {field("name","Drop name","Sankranti Party Pack","text",28)}
        <label>Occasion<input ref={occasionField} maxLength={32} value={d.occasion??""} placeholder="Optional"
          aria-invalid={!!occasionProblem} aria-describedby={occasionProblem?"occasion-help occasion-error":"occasion-help"}
          onChange={e=>change({occasion:e.target.value})}/></label>
        {occasionProblem&&<p role="alert" id="occasion-error">{occasionProblem} Changes have not been saved.</p>}
        <p id="occasion-help">Why would someone order this? Example: Sankranti · Feeds 8</p>
        <label>Story (optional)<textarea rows={4} value={d.story??""} aria-describedby="story-help"
          onChange={e=>change({story:Array.from(e.target.value).slice(0,300).join("")})}/></label>
        <p id="story-help">Why is this dish special? Where is it from, how is it made? {Array.from(d.story??"").length}/300</p>
        <label>What’s included<textarea rows={3} maxLength={500} placeholder="Biryani, 2 curries, 8 naan" value={d.contents} onChange={e=>change({contents:e.target.value})}/></label>
        {vagueContents(d.contents)&&<p role="status">Name the dish so customers know what they get</p>}
        <label>{d.poster?"Replace photo or video":"Photo or video"}<input className={d.poster?s.replace:undefined} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,video/mp4" onChange={e=>{
          const file=e.currentTarget.files?.[0];
          e.currentTarget.value="";
          if(file) void chooseFile(file);
        }}/></label>
        {uploading?<p>Uploading…</p>:d.poster?<div className={s.media}>
          {d.video?<video controls playsInline preload="metadata" src={mediaUrl(d.video)} poster={mediaUrl(d.poster)}/>:<img src={mediaUrl(d.poster)} alt={d.name||"Drop photo"}/>}
          <span>{d.video?"Video":"Photo"} attached</span>
          <button onClick={()=>change({poster:"",video:""})}>Remove</button>
        </div>:<p>Photos resize automatically · Upright MP4, best at 10–15 seconds and under 4 MB. Up to 20 seconds and 8 MB.</p>}
        {fileError&&<p role="alert">{fileError}</p>}
        {field("feeds","Feeds (people)","4","numeric",3)}
        <fieldset><legend>Allergens</legend><div className={s.chips}>{allergens.map(a=>
          <button key={a} type="button" aria-pressed={d.contains.includes(a)} onClick={()=>change({contains:toggle(d.contains,a)})}>{a}</button>
        )}</div></fieldset>
      </>)}
      {card(1,<>
        <div className={s.pair}>{field("price","Price ($)","25","numeric",3)}{field("stock","How many to sell","20","numeric",3)}</div>
        <p>Whole dollars from $5 to ${maxPriceDollars}. Offer 5 to {maxStockUnits} units.</p>
        <div className={s.pair}>{field("unit","One unit","box","text",24)}{field("plural","More than one","boxes","text",24)}</div>
        <fieldset><legend>Limit per phone</legend><div className={s.segment}>{["1","2","3","4"].map(limit=>
          <button key={limit} aria-pressed={d.limit===limit} onClick={()=>change({limit})}>{limit}</button>
        )}</div></fieldset>
      </>)}
      {card(2,<>
        <fieldset><legend>How customers get it</legend><div className={s.segment}>
          <button type="button" aria-pressed={!eatIn} onClick={()=>{if(eatIn)change({format:"pickup"});}}>Pickup</button>
          <button type="button" aria-pressed={eatIn} onClick={()=>{if(!eatIn)change({format:"dine_in"});}}>Dine in</button>
        </div></fieldset>
        <p>{eatIn?"Customers see: "+seatingLine:"Customers collect at the counter."} Central time.</p>
        {field("address",eatIn?"Restaurant address":"Pickup address","Street and suite","text",160)}
        {field("city","City","Prosper, TX")}
        {hosted&&state==="saved"&&saved&&saved.draft.address===d.address&&saved.draft.city===d.city&&d.address.trim()&&d.city.trim()&&
          <div><p role="status">{saved.draft.restaurantPin?
            <a target="_blank" rel="noreferrer" href={"https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(saved.draft.restaurantPin.lat+","+saved.draft.restaurantPin.lng)}>
              Check map · {saved.draft.restaurantPin.matched}</a>:"Address not verified. Distance won’t show."}</p>
            {!saved.draft.restaurantPin&&<button type="button" style={{minHeight:44}} onClick={retryLocation}>Check again</button>}</div>}
        {field("date",eatIn?"Dine-in date":"Pickup date","","date")}
        <div className={s.pair}>{field("start","From","","time")}{field("end","Until","","time")}</div>
        {field("prep","Prep time (minutes)","30","numeric",4)}
        <aside aria-live="polite"><b>Latest claim cutoff</b><br/>{cutoff===null?"Allow prep time plus 15 minutes.":when(cutoff)}</aside>
        {field("opens","Claims open","","datetime-local")}
        {field("cutoff","Claim cutoff (optional)","","datetime-local")}
        <p>Leave blank to use the latest cutoff, or choose an earlier time.</p>
        {field("phone",eatIn?"Restaurant phone":"Pickup phone","(555) 010-1234","tel",24)}
      </>)}
      {card(3,<>
        {field("commission","HelloDrop commission (%)","15.00","decimal",6)}
        <fieldset><legend>Restaurant fee</legend><div className={s.segment}>{(["none","drop","order"] as const).map(mode=>
          <button key={mode} aria-pressed={d.feeMode===mode} onClick={()=>{if(mode!==d.feeMode)change({feeMode:mode,fee:""});}}>{mode==="drop"?"Per Drop":mode==="order"?"Per order":"None"}</button>)}</div>
          {d.feeMode!=="none"&&field("fee","Fee ($)","0.00","decimal",8)}
        </fieldset>
        {pay("new")}{pay("returning")}
        <fieldset><legend>Who pays Stripe on a restaurant refund?</legend><div className={s.segment}>
          <button aria-pressed={d.refundStripe==="restaurant"} onClick={()=>change({refundStripe:"restaurant"})}>Restaurant</button>
          <button aria-pressed={d.refundStripe==="helloDrop"} onClick={()=>change({refundStripe:"helloDrop"})}>HelloDrop</button>
        </div></fieldset>
        {field("tax","Tax rate (%)","8.25","decimal",6)}
        <fieldset><legend>Tax treatment</legend><div className={s.segment}>
          <button aria-pressed={d.mode==="added"} onClick={()=>change({mode:"added"})}>Add at checkout</button>
          <button aria-pressed={d.mode==="included"} onClick={()=>change({mode:"included"})}>Included</button>
        </div></fieldset>
        <fieldset><legend>Who remits tax?</legend><div className={s.segment}>
          <button aria-pressed={d.remitter==="restaurant"} onClick={()=>change({remitter:"restaurant"})}>Restaurant</button>
          <button aria-pressed={d.remitter==="helloDrop"} onClick={()=>change({remitter:"helloDrop"})}>HelloDrop</button>
        </div></fieldset>
        {q&&<aside>One {d.unit} · <b>{dollars(priceFor(d,1)!.total)}</b> with tax</aside>}
      </>)}
      </fieldset>
      {active===3&&state==="saved"&&saved&&<Money saved={saved}/>}
      {hosted&&!catalog&&saved&&state==="saved"&&!uploading&&!errors.some(Boolean)&&
        <aside>Private test link for v{saved.revision} · Opens only after restaurant confirmation and founder activation.
          <a href={"https://staging-site.hellodrop.ai"+privatePath(saved.draft.city,saved.id,saved.revision).path}
            target="_blank" rel="noreferrer"> Open customer Drop</a>
        </aside>}
      <footer>
        <button disabled={uploading||state!=="saved"} className={s.preview} onClick={()=>advance(3)}>Preview as live</button>
        {practice&&saved&&state==="saved"&&!uploading&&<TestLink saved={saved}/>}
        {catalog?state==="saved"&&saved&&!uploading&&!errors.some(Boolean)?
          <a href={"/studio/drops#review-"+saved.id}>Review and send version {saved.revision}</a>:
          <p>Save a complete draft first.</p>:publishing&&state==="saved"&&saved&&!uploading?
          <Approval key={saved.id+saved.revision} saved={saved} valid={!errors.some(Boolean)}/>:<>
        <button disabled>Send to restaurant</button>
        <p>{publishing?"Save a complete draft first.":"Sending is disabled until restaurant approvals are ready."}</p></>}<p>{hosted?"Private staging. Use test data only.":"Local test only. Drafts clear when this server stops."}</p></footer>
    </main>
  </div>;
}
