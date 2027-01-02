import {randomBytes} from "node:crypto";
import {NextRequest,NextResponse} from "next/server";
import QRCode from "qrcode";
import {access,buyerCookie,cookieName,privateHeaders,signedIn} from "../../lib/simulation/access";
import {studioMarket} from "../../lib/drops/market";
import {publication,catalogScope} from "../../lib/pilot/publications";
import {connected,runPin} from "../../lib/pilot/studio-run";
import {mac} from "../../lib/pilot/ticket";
import {validEnvelope,openPass,passState,passToken} from "../../lib/pilot/saved-pass";

export const dynamic="force-dynamic";
const headers={...privateHeaders,"Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"};
const reject=()=>new Response(null,{status:404,headers});
function scope(req:NextRequest){
  const gate=access(req.headers.get("host")??"");
  if(typeof gate!=="object"||(!gate.local&&gate.host!=="staging-site.hellodrop.ai")||
    process.env.HD_PILOT!=="1"||process.env.HELLODROP_ALLOW_SMS!=="false"||process.env.LIVE_PAYMENTS!=="off"||
    !studioMarket()||req.nextUrl.search)return;
  if(runPin(process.env,gate.host)||catalogScope(process.env,gate.host))return gate;
}
export async function POST(req:NextRequest){
  const g=scope(req);
  if(!g||req.headers.get("origin")!==(g.local?"http://":"https://")+g.host||
    req.headers.get("content-type")!=="application/json"||Number(req.headers.get("content-length"))>300)return reject();
  let verifiedRead=false;
  try{
    const text=await req.text();
    if(text.length>300)return reject();
    const data=JSON.parse(text);
    const reading=typeof data.token==="string";
    const version=reading?data.token.split(".")[0]:data.version;
    if(typeof version!=="string"||!/^[-0-9a-f]{36}:[1-9]\d{0,8}$/.test(version))return reject();
    if(reading){
      if(!validEnvelope(data.token,g.key,g.host))return reject();
    }else if(!signedIn(g,"customer",req.cookies.get(cookieName(g,"customer"))?.value))return reject();
    verifiedRead=reading;
    const pin=runPin(process.env,g.host);
    const source=pin?(version===pin.id+":"+pin.revision?await connected(g.host):undefined):
      (await publication(g.host,version))?.source;
    if(!source)return reject();
    // Read only. Never run the checkout, staff, payment sync or redemption paths here.
    const {batch}=await source.store(false).load();
    if(version!==batch.version)return reject();
    if(!reading){
      const device=req.cookies.get(buyerCookie(g,true))?.value;
      if(!device||!/^[a-f0-9]{64}$/.test(device))return reject();
      const buyer=mac("studio-buyer:"+device);
      const own=batch.orders.find(o=>o.buyer===buyer&&o.code===data.code);
      if(!own||passState(batch,own,Date.now())?.status!=="Paid")return reject();
      return NextResponse.json({token:passToken(g.key,g.host,version,own)},{headers});
    }
    const state=openPass(batch,data.token,g.key,g.host,Date.now());
    if(!state)return reject();
    if(state.status!=="Paid")return NextResponse.json(state,{headers});
    const {code,...shown}=state;
    const qr=await QRCode.toDataURL("HD1:"+code,{width:320,margin:4,errorCorrectionLevel:"H"});
    return NextResponse.json({...shown,qr},{headers});
  }catch{return verifiedRead?new Response(null,{status:503,headers}):reject();}
}

// Explicitly isolated shell. The fragment never reaches routing, telemetry or
// asset requests. Unauthenticated GETs return no data and set no cookies.
export async function GET(req:NextRequest){
  if(!scope(req))return reject();
  const nonce=randomBytes(18).toString("base64");
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>HelloDrop private pass</title><style nonce="${nonce}">
body{font:17px/1.5 system-ui;background:#0b0b0b;margin:0;padding:16px;color:white}main{margin:4vh auto;max-width:380px;padding:24px;background:#faf8f4;border-radius:20px;color:#18181b;text-align:center;overflow-wrap:anywhere}p,h1{margin:8px 0}strong{display:block;font-size:clamp(48px,14vw,72px);letter-spacing:.08em}button{min-height:44px;font:inherit}main:before{content:"";display:block;width:80px;height:70px;margin:0 auto 8px;background:center/contain no-repeat url(/hellodrop.svg)}
.qr{display:block;position:relative;width:160px;max-width:100%;margin:auto}.qr img{display:block;width:100%}
.qr:after{content:"";position:absolute;inset:43%;background:white url(/icon.svg) center / auto 88% no-repeat}
</style><main><b>HelloDrop · Staging pass</b><h1 id="status" role="status">Checking pass…</h1><section></section><p id="notice" role="status"></p><button>Refresh pass</button></main>
<script nonce="${nonce}">
const box=document.querySelector("section"),title=document.querySelector("h1"),notice=document.querySelector("#notice");
let token="",ended="Pass ended",seq=0,lastChecked="",end=0,timer;
function clearPass(status){
 ++seq;clearTimeout(timer);end=0;lastChecked="";notice.textContent="";
 box.replaceChildren();title.textContent=status;
}
function expire(){
 if(!end)return;
 if(end<=Date.now())clearPass(ended);
 else timer=setTimeout(expire,Math.min(end-Date.now(),2147483647));
}
function add(tag,text){const el=document.createElement(tag);el.textContent=text;box.append(el);return el}
function unavailable(){
 clearPass("Pass unavailable");add("p","Reopen your original link or ask the restaurant for help.");
}
async function check(){
 const current=location.hash.slice(1);
 if(current!==token){clearPass("Checking pass…");token=current}
 if(!token)return unavailable();
 if(end&&end<=Date.now())return clearPass(ended);
 const request=++seq;
 if(document.hidden)return;
 try{
  const res=await fetch("/saved-pass",{method:"POST",credentials:"omit",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({token}),signal:AbortSignal.timeout(4000)});
  if(seq!==request||token!==location.hash.slice(1))return;
  if([400,401,403,404,410].includes(res.status))return unavailable();
  if(!res.ok)throw Error();
  const p=await res.json();if(seq!==request||token!==location.hash.slice(1))return;
  if(p.status!=="Paid")return clearPass(p.status||"Pass unavailable");
  if(!Number.isFinite(p.end)||!p.pickup||!p.qr)return unavailable();
  ended=p.ended;clearPass("Paid");end=p.end;expire();if(!end)return;
  lastChecked=new Date().toLocaleTimeString("en-US",{hour:"numeric",minute:"2-digit"});
  add("p",p.units+" × "+p.name);add("p",p.seller+" · "+p.address);
  const local=t=>new Date(t).toLocaleString("en-US",{timeZone:"America/Chicago",weekday:"short",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"});
  add("p",p.window+" "+local(p.start)+" – "+local(p.end)+" CT");
  if(p.seating)add("p",p.seating);add("p",p.instructions);add("strong",p.pickup);add("p","Order "+p.reference);
  const mark=add("span","");mark.className="qr";
  const img=document.createElement("img");img.alt="Backup QR";img.src=p.qr;mark.append(img);
 }catch{
  if(request!==seq||token!==location.hash.slice(1))return;
  if(end&&end<=Date.now())return clearPass(ended);
  if(lastChecked)notice.textContent="Couldn't refresh. Last checked "+lastChecked+".";
  else clearPass("Couldn't check pass. Try again.");
 }
}
document.querySelector("button").onclick=check;
window.addEventListener("hashchange",check);
document.addEventListener("visibilitychange",check);window.addEventListener("pageshow",check);
window.addEventListener("pagehide",()=>clearPass("Checking pass…"));
setInterval(()=>{if(!document.hidden&&end)check()},5000);
</script></html>`,{headers:{...headers,"Content-Type":"text/html; charset=utf-8",
    "Content-Security-Policy":"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}});
}
