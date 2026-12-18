import QRCode from "qrcode";
import {createHash,createHmac,randomBytes,randomInt,randomUUID} from "node:crypto";
import {renderToStaticMarkup} from "react-dom/server";
import {normalizeUSPhone} from "./stripe-test";
import {LogoLockup} from "../../app/logo-lockup";

// Trusted server commands; intentionally not installed as public routes/RPCs.
type Query=<T>(sql:string,values:unknown[])=>Promise<{rows:T[]}>;
export type PrivatePass={
  restaurant_name:string;address:string;drop_name:string;units:number;amount_cents:number;
  pickup_start:Date|string;pickup_end:Date|string;time_zone:string;
  state:"paid"|"used"|"expired"|"cancelled"|"refund_pending"|"refunded";pass_code:string|null;drop_slug:string;
};
type PassListItem={token:string;drop_name:string;restaurant_name:string;units:number;pickup_start:Date|string;state:PrivatePass["state"]};
const tokenPattern=/^[0-9a-f]{64}$/;
const digest=(s:string)=>createHash("sha256").update(s).digest("hex");
export function createPassStore(query:Query){
  return {
    async read(token:string){
      if(!tokenPattern.test(token))return null;
      return (await query<PrivatePass>("select * from hd_inventory.read_private_pass($1)",[token])).rows[0]??null;
    },
    // browserId is read from a trusted, server-issued HttpOnly cookie; never
    // accept it from form data, query params, token URL, or authentication hints.
    async list(browserId:string,session?:string){
      return (await query<PassListItem>("select * from hd_inventory.list_private_passes($1,$2)",
        [browserId,session&&tokenPattern.test(session)?digest(session):null])).rows;
    },
    async signOut(browserId:string,session:string){
      if(tokenPattern.test(session))await query("select hd_inventory.sign_out_pass_browser($1,$2)",[browserId,digest(session)]);
    },
    async beginOtp(id:string,browserId:string,phone:string,hash:string){
      await query("select hd_inventory.begin_pass_otp($1,$2,$3,$4)",[id,browserId,phone,hash]);
    },
    async finishOtp(id:string,browserId:string,hash:string,sessionHash:string){
      return (await query<{verified:boolean}>("select hd_inventory.finish_pass_otp($1,$2,$3,$4) verified",
        [id,browserId,hash,sessionHash])).rows[0]?.verified===true;
    },
    async leaseDelivery(){
      return (await query<{attempt_id:string;channel:"sms"|"email";token:string}>(
        "select * from hd_inventory.lease_pass_delivery()",[])).rows[0]??null;
    },
    async finishDelivery(id:string,outcome:"simulated_sent"|"simulated_failed"|"unavailable"){
      await query("select hd_inventory.finish_pass_delivery($1,$2)",[id,outcome]);
    }
  };
}
type Store=ReturnType<typeof createPassStore>;

// Synthetic local transport, no SMS/email dependency, no network calls.
// HMAC uses a private test-only secret; the short code itself is not persisted.
export function createMockPassAuth(store:Store,secret:Buffer,outbox:Map<string,{phone:string;code:string}>){
  if(secret.length<32)throw new Error("OTP key too short");
  const hash=(id:string,browser:string,code:string)=>createHmac("sha256",secret).update(id+"|"+browser+"|"+code).digest("hex");
  return {
    async begin(browser:string,number:string){
      const phone=normalizeUSPhone(number),id=randomUUID(),code=String(randomInt(0,1_000_000)).padStart(6,"0");
      await store.beginOtp(id,browser,phone,hash(id,browser,code));
      outbox.set(id,{phone,code}); // Local test harness only, not an HTTP response.
      return id;
    },
    async verify(id:string,browser:string,code:string){
      const session=randomBytes(32).toString("hex");
      if(!/^[0-9]{6}$/.test(code))return null;
      if(!await store.finishOtp(id,browser,hash(id,browser,code),digest(session)))return null;
      outbox.delete(id);
      return session;
    }
  };
}
// Actual DealsPro QR pattern: canonical ticket URL -> locally generated PNG,
// 240px, dark modules, white background. Four-module quiet zone for scanners.
export function passUrl(origin:string,token:string){
  if(!tokenPattern.test(token))throw new Error("Invalid pass token");
  const url=new URL(origin);
  if(url.protocol!=="https:"||url.username||url.password||url.pathname!=="/"||url.search||url.hash)
    throw new Error("Invalid canonical pass origin");
  return new URL("/ticket/"+token,url).href;
}
export async function passQr(origin:string,token:string){
  return QRCode.toDataURL(passUrl(origin,token),{
    width:240,margin:4,errorCorrectionLevel:"M",color:{dark:"#18181B",light:"#FFFFFF"}
  });
}
export async function simulatePassDelivery(store:Store,origin:string,result:"simulated_sent"|"simulated_failed"|"unavailable"){
  const attempt=await store.leaseDelivery();
  if(!attempt)return null;
  // Build scoped URL, but never deliver outside this synthetic harness.
  const url=passUrl(origin,attempt.token);
  await store.finishDelivery(attempt.attempt_id,result);
  return {attemptId:attempt.attempt_id,channel:attempt.channel,url,outcome:result};
}

const stateText:Record<PrivatePass["state"],string>={
  paid:"Already paid. Show this pass at the counter.",used:"Already collected.",
  expired:"Pickup window has ended.",cancelled:"This drop was cancelled. Do not travel to collect it.",
  refund_pending:"Refund pending. This pass is not valid for pickup.",refunded:"Refunded. This pass is not valid for pickup."
};
function time(value:Date|string,zone:string){
  return new Intl.DateTimeFormat("en-US",{timeZone:zone,weekday:"short",month:"short",day:"numeric",
    year:"numeric",hour:"numeric",minute:"2-digit",timeZoneName:"short"}).format(new Date(value));
}
function calendar(pass:PrivatePass){
  const escape=(s:string)=>s.replaceAll("\\","\\\\").replace(/\r\n|\r|\n/g,"\\n").replaceAll(",","\\,").replaceAll(";","\\;");
  const date=(d:Date|string)=>new Date(d).toISOString().replace(/[-:]/g,"").replace(/\.\d{3}Z$/,"Z");
  // No bearer link, pickup code or customer details in shared calendar entries.
  const data=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//HelloDrop//Pickup//EN","BEGIN:VEVENT",
    "UID:"+randomUUID()+"@hellodrop.invalid","DTSTAMP:"+date(new Date()),"DTSTART:"+date(pass.pickup_start),
    "DTEND:"+date(pass.pickup_end),"SUMMARY:"+escape(pass.drop_name+" pickup"),
    "LOCATION:"+escape(pass.restaurant_name+", "+pass.address),"END:VEVENT","END:VCALENDAR"].join("\r\n")+"\r\n";
  return "data:text/calendar;charset=utf-8,"+encodeURIComponent(data);
}
export function PrivatePassCard({pass,qr,supportNumber}:{pass:PrivatePass;qr:string|null;supportNumber?:string}){
  const active=pass.state==="paid"&&!!pass.pass_code&&!!qr;
  return <main className="pass">
    <header className="brand" aria-label="HelloDrop"><LogoLockup/></header>
    <section className="ticket">
      <div className="eyebrow">Restaurant pickup</div>
      <h1>{pass.drop_name}</h1>
      <p className="restaurant">{pass.restaurant_name}</p>
      <p className="address">{pass.address}</p>
      <div className="terms"><strong>{pass.units} {pass.units===1?"order":"orders"}</strong><strong>{(pass.amount_cents/100).toLocaleString("en-US",{style:"currency",currency:"USD"})}</strong></div>
      <div className="pickup"><b>Pickup window</b><div>{time(pass.pickup_start,pass.time_zone)}</div><div>to {time(pass.pickup_end,pass.time_zone)}</div></div>
      <p className={active?"paid":"inactive"} role="status">{stateText[pass.state]}</p>
      {active&&<div className="credential"><img src={qr!} width={240} height={240} alt="Pickup QR code to show at the restaurant"/><p>Pass code</p><strong className="code">{pass.pass_code}</strong></div>}
    </section>
    <nav aria-label="Pickup actions">
      {active&&<a href={calendar(pass)} download="hellodrop-pickup.ics">Add to calendar</a>}
      <a href={"/d/"+encodeURIComponent(pass.drop_slug)}>View this drop</a>
      {active&&supportNumber&&/^\+1[2-9][0-9]{2}[2-9][0-9]{6}$/.test(supportNumber)&&
        <a href={"sms:"+supportNumber+"?body="+encodeURIComponent("Problem with pass "+pass.pass_code)}>Problem with this order? Text us</a>}
    </nav>
  </main>;
}
const css=`*{box-sizing:border-box}body{margin:0;background:#141414;color:#fafafa;font:16px system-ui,sans-serif}.pass{max-width:460px;margin:0 auto;padding:24px 18px 36px}.brand{margin:0 0 16px}.brand .hd-lockup{width:76px;height:auto}.ticket{background:#202020;border:1px solid #393939;border-radius:24px;padding:24px}.eyebrow{font-size:13px;color:#d8d8d8}h1{font-size:30px;line-height:1.1;margin:10px 0}.restaurant{font-weight:700;margin:12px 0 3px}.address{font-size:14px;color:#c6c6c6;margin:0 0 22px}.terms{display:flex;justify-content:space-between;border-block:1px solid #414141;padding:15px 0}.terms strong:last-child{color:#ffae79}.pickup{font-size:14px;line-height:1.6;margin-top:20px}.paid,.inactive{background:#17392b;color:#b6f4ce;border-radius:10px;padding:12px;font-weight:650;line-height:1.4}.inactive{background:#442821;color:#ffccb9}.credential{text-align:center;background:#fff;color:#18181b;border-radius:16px;padding:12px 4px 18px}.credential img{max-width:100%;height:auto;image-rendering:pixelated}.credential p{font-size:12px;margin:4px 0}.code{letter-spacing:2px;font:700 20px ui-monospace,monospace;overflow-wrap:anywhere}nav{display:grid;gap:10px;margin-top:14px}nav a{border:1px solid #444;border-radius:14px;padding:14px;text-align:center;color:white;text-decoration:none;font-weight:650}a:focus-visible{outline:3px solid #ffae79}`;
const headers={"Content-Type":"text/html; charset=utf-8","Cache-Control":"private, no-store, max-age=0",
  "Referrer-Policy":"no-referrer","X-Robots-Tag":"noindex, nofollow, noarchive",
  "X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"};
export function createPrivatePassHandler(store:Pick<Store,"read">,origin:string,supportNumber?:string){
  return async (token:string)=>{
    const pass=await store.read(token);
    if(!pass)return new Response("Pass not found",{status:404,headers});
    const qr=pass.state==="paid"&&pass.pass_code?await passQr(origin,token):null;
    const markup=renderToStaticMarkup(<PrivatePassCard pass={pass} qr={qr} supportNumber={supportNumber}/>);
    return new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>HelloDrop purchase pass</title><style>'+css+'</style></head><body>'+markup+'</body></html>',{headers});
  };
}
