"use client";
import {useEffect,useState} from "react";

export function SavePass({version,code}:{version:string;code:string}){
  const [link,setLink]=useState(""),[message,say]=useState(""),[retry,again]=useState(0);
  useEffect(()=>{
    const request=new AbortController();
    setLink("");say("");
    void fetch("/saved-pass",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({version,code}),signal:request.signal}).then(async r=>{
        if(!r.ok)throw Error();
        const {token}=await r.json();
        if(!request.signal.aborted)setLink(location.origin+"/saved-pass#"+token);
      }).catch(()=>{if(!request.signal.aborted)say("Couldn’t prepare your link. Try again.")});
    return ()=>request.abort();
  },[version,code,retry]);
  async function copy(){
    try{await navigator.clipboard.writeText(link);say("Link copied.");}
    catch{say("Select the private link below to copy it.");}
  }
  async function share(){
    if(!navigator.share)return copy();
    try{await navigator.share({title:"HelloDrop pickup pass",url:link});say("Pass shared.");}
    catch(e){if(!(e instanceof Error&&e.name==="AbortError"))say("Sharing unavailable. Use Copy link.");}
  }
  return <div style={{padding:"12px 0",borderTop:"1px solid #d8d1cc"}}>
    <strong>Save my pass</strong>
    <p>Anyone with this link can use this pass. Share it only with someone you trust.</p>
    {link?<div style={{display:"flex",gap:12,flexWrap:"wrap"}}>
      <button type="button" className="p1b-small" style={{minHeight:44}} onClick={copy}>Copy link</button>
      <button type="button" className="p1b-small" style={{minHeight:44}} onClick={share}>Share private pass</button>
    </div>:message?<button type="button" onClick={()=>again(n=>n+1)}>Try again</button>:<small>Preparing private link…</small>}
    <span role="status">{message}</span>
    {message.startsWith("Select")&&<input aria-label="Private pass link" style={{maxWidth:"100%"}} readOnly value={link} onFocus={event=>event.currentTarget.select()}/>}
  </div>;
}
