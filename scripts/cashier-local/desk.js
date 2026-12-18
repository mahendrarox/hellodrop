"use strict";
const byId=id=>document.getElementById(id);
const time=t=>new Date(t).toLocaleTimeString("en-US",{timeZone:"America/Chicago",hour:"numeric",minute:"2-digit"});
let busy=false,selected="",scanner,processing=false;
async function post(path,data={}){
  const response=await fetch(path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
  if(!response.ok)throw Error(await response.text());
  return response.json();
}
function status(message,ok=false){
  byId("status").textContent=message;
  byId("status").className=ok?"ok":"";
}
async function refresh(){
  const {rows,final_count,use_starts_at:start,use_ends_at:end}=await post("/list");
  byId("window").textContent="Pickup "+time(start)+" – "+time(end)+" CT";
  byId("list").replaceChildren();
  const remaining=rows.filter(row=>row.state==="paid").reduce((n,row)=>n+row.units,0);
  byId("totals").textContent="Final count: "+final_count+" trays · "+remaining+" remaining";
  for(const row of rows){
    const div=document.createElement("div"),left=document.createElement("div"),code=document.createElement("b"),count=document.createElement("small");
    div.className="row item";code.textContent=row.pass_code;
    count.textContent=row.units+(row.units===1?" tray":" trays")+" · "+({paid:"Ready",used:"Collected "+time(row.picked_up_at),refunded:"Refunded",refund_pending:"Refund pending",expired:"Expired",cancelled:"Cancelled"}[row.state]||"Unavailable");
    left.append(code,count);div.append(left);
    if(row.state==="paid"){
      const button=document.createElement("button");button.textContent="Can’t fulfil";
      button.onclick=()=>{selected=row.pass_code;byId("which").textContent=selected+" · "+count.textContent;
        byId("reason").value="ran_out";byId("warning").hidden=true;byId("refund").showModal()};
      div.append(button);
    }
    byId("list").append(div);
  }
}
async function submit(credential,action){
  if(busy)return;
  busy=true;
  try{
    const decision=await post("/action",{credential,action});
    const label=decision.quantity+(decision.quantity===1?" tray":" trays");
    const messages={redeemed:"Collected · "+label,already_redeemed:"Already collected at "+time(decision.pickup_time)+" CT. Do not hand out again.",
      refunded:"Refunded. Do not hand out.",refund_pending:decision.simulated==="completed"?"Full refund simulated · "+label:"Refund queued · "+label,
      invalid_pass:"Pass not found for this drop.",expired:"Pickup window ended.",outside_window:"Pickup has not started.",
      cancelled:"Drop cancelled.",invalid_offline_time:"Check the recorded pickup time and the 24-hour entry deadline.",rate_limited:"Too many incorrect codes. Wait a minute."};
    status(messages[decision.result]||"Check the pickup list.",decision.result==="redeemed");
    await refresh();
  }catch(error){status(error.message)}
  finally{busy=false}
}
byId("login").onsubmit=async event=>{
  event.preventDefault();
  try{await post("/sign-in",{password:byId("password").value});await refresh();
    byId("password").value="";byId("login").hidden=true;byId("desk").hidden=false;byId("exit").hidden=false;byId("error").textContent="";
  }catch(error){byId("error").textContent=error.message}
};
byId("exit").onclick=async()=>{await stop();await post("/sign-out");location.reload()};
byId("manual").onsubmit=event=>{event.preventDefault();submit(byId("code").value,{action:"redeem"});byId("code").value=""};
byId("offline").onsubmit=event=>{event.preventDefault();submit(byId("paper").value,{action:"offline",pickedUpAt:new Date(byId("time").value).toISOString()});event.target.reset()};
byId("reason").onchange=()=>{byId("warning").hidden=byId("reason").value!=="closed"};
byId("cancel").onclick=()=>byId("refund").close();
byId("confirm").onclick=()=>{byId("refund").close();submit(selected,{action:"failure",reason:byId("reason").value})};
byId("print").onclick=async()=>{try{await refresh();window.print()}catch(error){status(error.message)}};
// Adapted from DealsPro app/scan/page.tsx. Stop the stream before submitting,
// suppress duplicate camera callbacks, and allow a manual code when offline.
async function stop(){
  if(scanner?.isScanning)await scanner.stop();
  scanner?.clear();byId("scan").textContent="Scan pickup QR";
}
byId("scan").onclick=async()=>{
  if(scanner?.isScanning){await stop();return}
  if(busy)return;
  processing=false;byId("scan").disabled=true;
  try{
    scanner??=new Html5Qrcode("reader");
    const viewportWidth=Math.min(window.innerWidth-40,400);
    await scanner.start({facingMode:"environment"},{fps:10,qrbox:{width:220,height:220},
      videoConstraints:{facingMode:"environment",width:{ideal:viewportWidth},height:{ideal:viewportWidth}}},
      async decodedText=>{
        if(processing)return;
        processing=true;await stop();await submit(decodedText,{action:"redeem"});
      },()=>{});
    const video=byId("reader").querySelector("video");
    if(video){video.playsInline=true;video.muted=true}
    byId("scan").textContent="Stop camera";
  }catch{status("Camera unavailable. Enter the pass code or choose a QR image.")}
  finally{byId("scan").disabled=false}
};
byId("file").onchange=async event=>{
  const image=event.target.files[0];if(!image||busy)return;
  try{await stop();scanner??=new Html5Qrcode("reader");
    const decoded=await scanner.scanFile(image,false);await submit(decoded,{action:"redeem"});
  }catch{status("Could not read the QR. Enter the pass code.")}
  finally{event.target.value=""}
};
window.addEventListener("pagehide",()=>void stop());

setInterval(()=>{if(!byId("desk").hidden&&!document.hidden&&!busy)refresh().catch(()=>status("Pickup list is out of date. Check your connection."))},15000);
