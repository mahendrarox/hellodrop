"use client";
import {useEffect,useRef,useState,type FormEvent} from "react";
import {mobileTransport} from "../mobile/transport";
import {LogoIcon} from "../../logo-icon";
import {allergens,central,estimate,nextPickup,type Board,type Run} from "../../../lib/studio/planner";
import {parseMoneyToCents} from "../../../lib/drops/drop";
import "./run-planner.css";

const usd=(cents:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(cents/100);
const when=(time:string)=>new Intl.DateTimeFormat("en-US",{weekday:"short",month:"short",day:"numeric",
  hour:"numeric",minute:"2-digit",timeZone:"America/Chicago"}).format(new Date(time));
const revision=(r:Run)=>({id:r.id,version:r.version,revision:r.revision});
function editForm(b:Board,r?:Run){
  const dates=r?{opens:central(r.opens),closes:central(r.closes),start:central(r.start),end:central(r.end)}:nextPickup(b.now);
  return {...dates,request:crypto.randomUUID(),name:r?.name??"Biryani Family Tray",
    description:r?.description??"Chicken biryani with raita · Serves 4",includes:r?.includes.join(", ")??"Family tray, Cucumber raita",
    allergens:r?.allergens??[],quantity:String(r?.quantity??25),price:String((r?.price??2500)/100),
    processing:((r?.processing??103)/100).toFixed(2),prep:String(r?.prep??90),
    media:r?.poster.includes("taco")?"taco":"biryani",...(r?revision(r):{})};
}
type Draft=ReturnType<typeof editForm>;
async function request(action:string,data:object={}):Promise<Board|null>{
  const res=await fetch("/__studio/"+action,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
  const payload=await res.json();
  if(res.status===401&&action==="board")return null;
  if(!res.ok)throw Error(payload.error||"Could not verify the run.");
  return action==="logout"?null:payload;
}
function Costs({price,fee,board}:{price:number;fee:number;board:Board}){
  const net=estimate(board.rate,price,board.creator!,fee);
  return <div className="plan-cost"><div>Commission · {board.rate}% <b>{usd(Math.round(board.rate*price/100))}</b></div>
    <div>Processing estimate <b>−{usd(fee)}</b></div><div>New buyer creator fee <b>−{usd(board.creator!)}</b></div>
    <div className={net<0?"negative":"positive"}>Per one-unit order <b>{usd(net)}</b></div></div>;
}
function Editor({form:d,setForm,board,onSave,cancel,busy}:{form:Draft;setForm:(draft:Draft)=>void;board:Board;
  onSave:()=>void;cancel:()=>void;busy:boolean}){
  const field=(key:keyof Draft,title:string,type="text",locked=false)=><label>{title}
    <input type={type} required inputMode={key==="price"||key==="processing"?"decimal":key==="quantity"||key==="prep"?"numeric":undefined} readOnly={locked} value={String(d[key]??"")}
      onChange={e=>setForm({...d,[key]:e.target.value})}/></label>;
  const price=parseMoneyToCents(d.price)??0,fee=parseMoneyToCents(d.processing)??0;
  const [preview,setPreview]=useState<{url:string;video:boolean}|null>(null);
  useEffect(()=>()=>{if(preview)URL.revokeObjectURL(preview.url)},[preview]);
  return <form className="plan-grid" onSubmit={e=>{e.preventDefault();onSave()}}>
    <div className="plan-panel">
      <h2>Offer</h2>
      {field("name","Dish name","text",!!d.id)}
      {field("description","Description")}
      {field("includes","What's included, separated by commas")}
      <div className="plan-pair">{field("price","Price ($)")}{field("quantity","Units","number")}</div>
      <label>Sample video<select disabled={!!d.id} value={d.media} onChange={e=>setForm({...d,media:e.target.value})}>
        <option value="biryani">Biryani tray</option><option value="taco">Taco meal</option></select></label>
      <details className="plan-media"><summary>Preview a photo or video</summary>
        <p>Only on this device. Saving uses the sample video.</p>
        <label>Photo library or camera<input type="file" accept="image/*,video/*" onChange={e=>{
          const file=e.target.files?.[0];
          if(file)setPreview({url:URL.createObjectURL(file),video:file.type.startsWith("video/")});
        }}/></label>
        {preview&&(preview.video?<video controls playsInline src={preview.url}/>:<img alt="Dish preview" src={preview.url}/>)}
      </details>
      <fieldset><legend>Allergens</legend>
        {allergens.map(a=><label key={a}><input type="checkbox" checked={d.allergens.includes(a)}
          onChange={e=>setForm({...d,allergens:e.target.checked?
            a==="None declared"?[a]:[...d.allergens.filter(x=>x!=="None declared"),a]:d.allergens.filter(x=>x!==a)})}/>{a}</label>)}
      </fieldset>
      <hr/><h2>Schedule</h2><p>Central time · Leave 15 minutes for final counts in addition to kitchen prep.</p>
      <div className="plan-pair">{field("opens","Opens","datetime-local")}{field("closes","Order cutoff","datetime-local")}
        {field("start","Pickup starts","datetime-local")}{field("end","Pickup ends","datetime-local")}
        {field("prep","Prep minutes","number")}{field("processing","Processing per claim ($)","text",!!d.id)}</div>
      <p>{d.id?"Material changes require both approvals again. Start a new Drop for a different dish.":"Review the sample values with the restaurant. A draft stays private."}</p>
      <div className="plan-actions plan-save"><button disabled={busy}>{d.id?"Save changes":"Save draft"}</button>
        <button disabled={busy} className="quiet" type="button" onClick={cancel}>Cancel</button></div>
    </div>
    <aside className="plan-panel">
      <video key={d.media} controls playsInline muted preload="none" poster={"/p1a-fixtures/"+d.media+".webp"} src={"/p1a-fixtures/"+d.media+"-motion.webm"}/>
      <div className="plan-title"><h2>{d.name}</h2><b>{usd(price)}</b></div><p>{d.description}</p>
      <div className="plan-sub">{d.quantity} units · {usd((Number(d.quantity)||0)*price)} at sellout</div>
      <Costs price={price} fee={fee} board={board}/>
      <p>Estimated contribution before overhead. Actual fees and refunds can change this amount.</p>
    </aside>
  </form>;
}
function RunReview({board:b,run:r,onEdit,onDecide,busy,practice}:{practice?:(op:string)=>void;board:Board;run:Run;onEdit:()=>void;
  onDecide:(payload:object)=>void;busy:boolean}){
  const admin=b.role==="admin";
  const [note,setNote]=useState("");
  const future=Date.parse(r.opens)>Date.parse(b.now);
  const net=admin?estimate(b.rate,r.price,b.creator!,r.processing!):null;
  const state=r.cancelled?"Cancelled":r.approved?future?"Scheduled":Date.parse(b.now)>=Date.parse(r.closes)?"Closed":"Open in rehearsal":
    !future?"Reschedule":r.confirmed?"Awaiting founder":"Awaiting restaurant";
  const editable=b.active&&(future||!r.approved)&&!r.cancelled;
  const canDecide=editable&&future&&!r.approved&&(admin?r.confirmed:!r.confirmed);
  return <article className="plan-panel plan-review">
    <div><video controls preload="none" poster={r.poster} src={r.video} playsInline muted/>
      {admin&&<Costs board={b} price={r.price} fee={r.processing!}/>}</div>
    <div><span className={"plan-badge"+(r.approved?" approved":"")}>{state}</span>
      <div className="plan-title"><h2>{r.name}</h2><b>{usd(r.price)}</b></div>
      <p>{r.description}</p><div className="plan-sub">{r.quantity} units · {usd(r.quantity*r.price)} at sellout</div>
      <dl>{[["Includes",r.includes.join(", ")],["Allergens",r.allergens.join(", ")],["Opens",when(r.opens)],["Cutoff",when(r.closes)],
        ["Pickup",when(r.start)+" – "+when(r.end).split(", ").at(-1)],["Prep",r.prep+" minutes"]].map(([label,value])=>
          <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      <p>Central time · Version {r.version.slice(0,8)}</p>
      <div className="plan-checks"><span>{r.confirmed?"✓":"○"} Restaurant</span><span>{r.approved?"✓":"○"} Founder</span></div>
      {canDecide&&<p>{admin?"Check the video, offer, portion, value, capacity and restaurant history before scheduling.":"Confirm the dish, price, batch size, allergens and pickup window for this version."}</p>}
      {practice&&canDecide&&net!==null&&net<0&&<p role="alert">Raise the price to cover costs before scheduling.</p>}
      {!practice&&canDecide&&net!==null&&net<0&&<label>Founder budget note<input value={note} onChange={e=>setNote(e.target.value)} maxLength={300}/></label>}
      {net!==null&&<p className="plan-net">Estimated contribution · <b>{usd(net)} per order</b></p>}
      <div className="plan-actions plan-decide">
        {practice&&editable&&future&&!r.confirmed&&<button disabled={busy} onClick={()=>practice("simulate")}>Simulate restaurant confirmation</button>}
        {canDecide&&<button disabled={busy||!!practice&&net!==null&&net<0} onClick={()=>onDecide({...revision(r),expected:net,note})}>{practice?"Approve test schedule":admin?"Approve schedule":"Confirm offer"}</button>}
        {admin&&editable&&<button className="quiet" disabled={busy} onClick={onEdit}>Edit run</button>}
        {practice&&<button type="button" className="quiet" disabled={busy} onClick={()=>{
          if(window.confirm("Remove this practice Drop?"))practice("remove");
        }}>Remove</button>}
      </div>
    </div>
  </article>;
}
export function RunPlanner({mobile=false}:{mobile?:boolean}){
  const [send]=useState(()=>mobile?mobileTransport():request);
  const sequence=useRef(0);
  const [board,setBoard]=useState<(Board&{device?:boolean})|null>(null),[form,setForm]=useState<Draft|null>(null);
  const [busy,setBusy]=useState(true),[error,setError]=useState(""),[key,setKey]=useState("");
  async function action(op:string,payload:object={}){
    sequence.current++;setBusy(true);setError("");
    try{setBoard(await send(op,payload));setKey("");setForm(null);window.scrollTo(0,0)}
    catch(e){setError(e instanceof Error?e.message:"Could not save.");window.scrollTo(0,0)}
    finally{setBusy(false)}
  }
  useEffect(()=>{
    let active=true;
    send("board").then(initial=>{if(active)setBoard(initial)}).catch(()=>{
      if(active)setError("The rehearsal server is unavailable.");
    }).finally(()=>{if(active)setBusy(false)});
    return ()=>{active=false};
  },[send]);
  useEffect(()=>{
    if(!mobile||form||busy||!board)return;
    let active=true;
    const refresh=async()=>{
      if(document.visibilityState!=="visible")return;
      const id=++sequence.current;
      try{
        const update=await send("board");
        if(active&&sequence.current===id){setBoard(update);setError("")}
      }catch{if(active&&sequence.current===id)setError("Sync interrupted. Refresh before editing.")}
    };
    const timer=setInterval(refresh,30000);
    document.addEventListener("visibilitychange",refresh);
    return ()=>{active=false;clearInterval(timer);document.removeEventListener("visibilitychange",refresh)};
  },[mobile,form,busy,board,send]);
  const login=(e:FormEvent)=>{e.preventDefault();void action("login",{key})};
  return <div className="run-plan"><header><div><LogoIcon size={34}/><strong>Hello<span>Drop</span> Studio</strong>
    {mobile&&board&&<span className="plan-mode">{board.device?"This device":"Shared drafts"}</span>}
    {!mobile&&board&&<button className="quiet" disabled={busy} onClick={()=>action("logout")}>Sign out</button>}</div></header>
    <main><div className="plan-strip">{mobile?"Staging · Test data only · No publishing or payments":"Local rehearsal · Payments and messaging off"}</div>
      {mobile&&board?.device&&<p className="plan-device">Saved in this browser only. Shared storage is not connected.</p>}
      {error&&<p role="alert">{error}</p>}
      {!board&&mobile?<section className="plan-panel"><h1>{busy?"Opening Studio…":"Unable to open drafts"}</h1>
        {!busy&&<button onClick={()=>action("board")}>Retry</button>}</section>:!board?<form className="plan-panel plan-login" onSubmit={login}><h1>Drop planner</h1><p>Use the founder or restaurant key from the local server.</p>
        <label>Sign-in key<input type="password" autoComplete="off" disabled={busy} required value={key} onChange={e=>setKey(e.target.value)}/></label>
        <button disabled={busy}>Sign in</button></form>:<>
        <div className="plan-heading"><div><p>{board.restaurant} · {board.area} · {board.role==="admin"?"Founder":"Restaurant"}</p>
          <h1>{form?form.id?"Edit run":"New Drop":"Drop schedule"}</h1></div>
          {!form&&<div className="plan-actions"><button disabled={busy} className="quiet" onClick={()=>action("board")}>Refresh</button>
            {board.active&&board.role==="admin"&&<button disabled={busy} onClick={()=>{setForm(editForm(board));window.scrollTo(0,0)}}>New Drop</button>}</div>}</div>
        {form?<Editor form={form} setForm={setForm} board={board} busy={busy} onSave={()=>action("save",form)} cancel={()=>{setForm(null);setError("")}}/>:
          board.runs.length?board.runs.map(r=><RunReview practice={mobile?op=>action(op,revision(r)):undefined} key={r.revision+r.id} run={r} board={board} busy={busy}
            onEdit={()=>{setForm(editForm(board,r));window.scrollTo(0,0)}} onDecide={data=>action("decide",data)}/>):
            <section className="plan-panel"><h2>No runs yet</h2><p>{board.role==="admin"?"Start a Drop to review pricing and pickup times.":"The founder’s draft will appear here for your approval."}</p></section>}
      </>}
    </main></div>;
}
