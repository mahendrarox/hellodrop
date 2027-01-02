"use client";
import {useEffect,useState} from "react";
import QRCode from "qrcode";
import {practiceShare} from "../../lib/creators/short-link";
import {copyToClipboard} from "../../lib/creators/links";

// Render only from an authoritative, approved practice distribution row.
// This component creates no creator, campaign, order, or attribution record.
export function CreatorShare({name,approved}:{name:string;approved:boolean}){
  const share=approved?practiceShare(name):undefined;
  if(!share)return null;
  return <ShareControls key={share.link} link={share.link} caption={share.caption}/>;
}
function ShareControls({link,caption}:{link:string;caption:string}){
  const [qr,setQr]=useState("");
  const [notice,setNotice]=useState("");
  const [qrFailed,setQrFailed]=useState(false);
  useEffect(()=>{
    let current=true;
    QRCode.toDataURL(link,{width:320,margin:4,errorCorrectionLevel:"M"})
      .then(value=>{if(current)setQr(value);})
      .catch(()=>{if(current)setQrFailed(true);});
    return ()=>{current=false;};
  },[link]);
  async function copy(value:string,label:string){
    setNotice(await copyToClipboard(value)?label+" copied.":"Copy unavailable. Select the text to copy.");
  }
  const action={minHeight:44,minWidth:44,boxSizing:"border-box" as const,display:"inline-flex",alignItems:"center",padding:"8px 12px"};
  return <section aria-label="Creator sharing" style={{minWidth:0,overflowWrap:"anywhere"}}>
    <p>Private staging practice · Do not post publicly.</p>
    <p>{link}</p>
    <button type="button" style={action} onClick={()=>void copy(link,"Link")}>Copy link</button>
    <p>{caption}</p>
    <button type="button" style={action} onClick={()=>void copy(caption,"Caption")}>Copy caption</button>
    <p>{qr?<a style={action} href={qr} download="hellodrop-practice-creator.png">Download QR</a>:
      <span role="status">{qrFailed?"QR unavailable. Use the link instead.":"Preparing QR…"}</span>}</p>
    <p role="status">{notice}</p>
  </section>;
}
