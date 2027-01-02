"use client";
import {createContext,useContext,useEffect,useId,useRef,useState,type FormEvent,type ReactNode} from "react";
import {editMobileInput} from "../../lib/drops/mobile-input";
import {AlertsConsent} from "../p1a-preview/alerts-consent";
import {placement,validateEntry,successText,retryText,limitedText,type Situation} from "../../lib/alerts/placement";
import {LogoLockup} from "../logo-lockup";

const Device=createContext({joined:false,pass:false,join:()=>{},area:""});
export const useDevice=()=>useContext(Device);
export function AlertProvider({joined=false,pass=false,area="",children}:{joined?:boolean;pass?:boolean;area?:string;children:ReactNode}){
  const [added,setAdded]=useState(false);
  return <Device.Provider value={{joined:joined||added,pass,area,join:()=>setAdded(true)}}>{children}</Device.Provider>;
}
export function HomeMark({size=58}:{size?:number}){
  return <a href="/" aria-label="HelloDrop" className="alert-mark"><LogoLockup size={size}/></a>;
}
export async function submitAlert(data:FormData,surface:string,id:string){
  const values={phone:String(data.get("phone")??""),zip:String(data.get("zip")??"").trim(),
    consent:data.get("nextDrop")==="on",version:String(data.get("nextDropVersion")??""),localZip:surface==="zip"};
  const valid=validateEntry(values);
  if(valid.error)return valid;
  try{
    const response=await fetch("/api/alerts",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({...values,website:data.get("website")??"",surface,id}),signal:AbortSignal.timeout(9000)});
    if(response.ok&&(await response.json()).ok===true)return {error:""};
    if(response.status===429)return {error:limitedText};
  }catch{/* Keep all fields and the retry identifier. */}
  return {error:retryText};
}
export function AlertForm({surface,zip=false,afterPass,onEdit,onSave}:{surface:string;zip?:boolean;afterPass?:string;onEdit?:(value:boolean)=>void;onSave?:()=>void}){
  const device=useDevice();
  const [error,show]=useState(""),[success,saved]=useState(false),[busy,wait]=useState(false);
  const attempt=useRef(""),sending=useRef(false);
  const uid=useId();
  const [hint,guide]=useState("");
  async function send(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(sending.current)return;
    const form=event.currentTarget;
    sending.current=true;wait(true);show("");
    try{
      attempt.current ||= crypto.randomUUID();
      const result=await submitAlert(new FormData(form),zip?"zip":surface,attempt.current);
      if(result.error){
        show(result.error);
        if("field" in result){
          const field=form.elements.namedItem(result.field) as HTMLElement;
          requestAnimationFrame(()=>field?.focus());
        }
      }else{
        delete form.parentElement!.dataset.editing;form.reset();saved(true);device.join();onEdit?.(false);onSave?.();
      }
    }catch{show(retryText);}finally{wait(false);sending.current=false;}
  }
  return <section className="hd-join" aria-label="DropList signup">
    {success?<p role="status">{successText}</p>:<form noValidate method="post" action="/api/alerts" onSubmit={send}
      onChange={event=>{event.currentTarget.parentElement!.dataset.editing="true";attempt.current="";show("");onEdit?.(true);}} aria-describedby={uid}>
      <h2>{afterPass?"Text me the next Drop":"Get HelloDrop Alerts"}</h2>
      {afterPass&&<p>Mobile number ending in ••• {afterPass}. Enter your mobile number to join.</p>}
      <label>Mobile number<input type="tel" inputMode="tel" name="phone" autoComplete="tel" maxLength={24} required readOnly={busy} placeholder="214-555-0123"
        aria-describedby={uid+"-hint"} onChange={e=>{const next=editMobileInput(e.currentTarget,true,(e.nativeEvent as InputEvent).inputType);guide(next.hint);}}/></label>
      <small id={uid+"-hint"} aria-live="polite">{hint===error?"":hint}</small>
      {zip&&<label>ZIP code<input type="text" inputMode="numeric" name="zip" autoComplete="postal-code" maxLength={5} required readOnly={busy}/></label>}
      <input type="text" name="website" aria-hidden="true" tabIndex={-1} autoComplete="off" hidden/>
      <AlertsConsent source="alerts" disabled={busy}/>
      <small>Staging · Test numbers only. No texts will be sent.</small>
      <div id={uid} role="alert">{error}</div>
      <button type="submit" aria-busy={busy}>{busy?"Saving…":zip?"Text me when you're here":"Text me the next Drop"}</button>
    </form>}
  </section>;
}
export function AlertCorner({city,hasPass=false,kind="info"}:{city?:string;hasPass?:boolean;kind?:Situation}){
  const device=useDevice(),[dismissed,dismiss]=useState(false);
  const dlg=useRef<HTMLDialogElement>(null),opener=useRef<HTMLAnchorElement>(null),id=useId();
  const [done,finished]=useState(false);
  const corner=placement(kind,device.joined,device.pass||hasPass).corner;
  const show=city?!dismissed&&!device.joined:corner==="alerts";
  useEffect(()=>{
    const back=()=>{if(dlg.current?.open)dlg.current.close()};
    window.addEventListener("popstate",back);return ()=>window.removeEventListener("popstate",back);
  },[]);
  if(!show&&!done)return !city&&corner==="passes"?<a className="alert-link" href="/passes">My passes</a>:null;
  return <div className={city?"alert-city":"alert-corner"}>
    <a href="/alerts" ref={opener} className="alert-link" aria-haspopup="dialog" onClick={e=>{
      if(!dlg.current?.showModal||e.metaKey||e.ctrlKey)return;
      e.preventDefault();dlg.current.showModal();
      history.pushState({...history.state,alertSheet:id},"",location.href);
    }}>{city?"In "+city+"? Get alerts for your city":<>
      <svg aria-hidden width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10 20q2 4 4 0"/></svg>Alerts</>}</a>
    {city&&<button type="button" onClick={()=>{document.cookie="hd-region=local; Path=/; SameSite=Lax; Max-Age=7776000";dismiss(true)}}>I'm in North Texas</button>}
    <dialog className="alert-sheet" aria-label="Get HelloDrop Alerts" ref={dlg} onClose={()=>{
      if(history.state?.alertSheet===id)history.back();
      if(done){finished(false);document.querySelector<HTMLAnchorElement>(".alert-mark, .hd-logo-link")?.focus();}
      else opener.current?.focus();
    }}>
      <button type="button" aria-label="Close alerts" onClick={()=>dlg.current?.close()}>Close</button>
      <AlertForm surface="sheet" zip={!!city} onSave={()=>finished(true)}/>
    </dialog>
  </div>;
}
const messages:Partial<Record<Situation,string>>={
  gone:"That Drop is gone.",empty:"The next Drop is cooking.",held:"Someone is checking out",
  failed:"Couldn't load Drops. Try again.",stopped:"This Drop is closed",closed:"This Drop is closed",
  sold_out:"Sold out",empty_tab:"No Indian Drops right now.",passes:"No passes on this device."
};
export function AlertSection({kind,onEdit,all,afterPass,hideMessage}:{kind:Situation;hideMessage?:boolean;onEdit?:(value:boolean)=>void;all?:()=>void;afterPass?:string}){
  const {joined}=useDevice();
  const [justSaved,setSaved]=useState(false);
  const decision=placement(kind,joined);
  if(!messages[kind]&&!justSaved&&decision.form==="none")return null;
  return <div className="alert-section">
    {!hideMessage&&messages[kind]&&<h2>{messages[kind]}</h2>}
    {kind==="failed"&&<a href="/prosper">Try again</a>}
    {decision.home&&(all?<button onClick={all}>See all Drops</button>:<a href="/">See open Drops</a>)}
    {justSaved?<p role="status">{successText}</p>:decision.confirmation?<p>You're on the DropList. We'll text you when the next Drop opens.</p>:
      (decision.form==="full"||decision.form==="afterPass")&&<AlertForm surface={kind} afterPass={afterPass} onEdit={onEdit} onSave={()=>setSaved(true)}/>}
  </div>;
}
export function CustomerHeader({pass=false}:{pass?:boolean}){
  return <div className="alerts-head"><HomeMark/><AlertCorner hasPass={pass}/></div>;
}
