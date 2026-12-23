import {createHmac,randomBytes} from "node:crypto";
import {assertAuthSmsAllowed,assertStartupSafety,type EnvLike} from "../env/guards";
import {pickupEnd,type Store} from "./run";
export type Challenge={owner:string;issued:number;browser:string;sid?:string;attempts:number};
export type AuthState={sent:number[];challenge?:Challenge;grants?:Record<string,{browser:string;until:number}>};

export function enabled(e:EnvLike){
  try{
    const to=e.HELLODROP_SMS_ALLOWLIST??"";
    assertAuthSmsAllowed(to,e);
    return e.HD_VERIFY_PILOT==="1"&&e.HD_PILOT==="1"&&e.LIVE_PAYMENTS==="off"&&
      e.VERCEL_ENV==="preview"&&["delivery/issue-403","delivery/issue-405","delivery/issue-407"].includes(e.VERCEL_GIT_COMMIT_REF??"")&&
      e.HELLODROP_ENV==="staging"&&e.HELLODROP_ALLOW_TRANSACTIONAL_SMS!=="true"&&
      e.HELLODROP_ALLOW_MARKETING_SMS!=="true"&&/^\+1[2-9]\d{9}$/.test(to)&&
      /^AC[a-fA-F0-9]{32}$/.test(e.TWILIO_ACCOUNT_SID??"")&&/^VA[a-fA-F0-9]{32}$/.test(e.HD_VERIFY_SERVICE??"")&&
      /^[a-fA-F0-9]{32}$/.test(e.TWILIO_AUTH_TOKEN??"")&&/^[a-f0-9]{64}$/.test(e.HD_REHEARSAL_KEY??"")&&
      assertStartupSafety(e).supabaseRef===e.HELLODROP_STAGING_SUPABASE_REF;
  }catch{return false;}
}
const lifetime=30*86400000;
const fresh=()=>randomBytes(32).toString("hex");
export function recovery(db:Store,e:EnvLike,transport:typeof fetch=fetch,clock=Date.now){
  if(!enabled(e))throw Error("Disabled");
  const to=e.HELLODROP_SMS_ALLOWLIST!;
  const service=e.HD_VERIFY_SERVICE!;
  const digest=(value:string)=>createHmac("sha256",e.HD_REHEARSAL_KEY!).update(["recovery",service,to,value].join("|")).digest("hex");
  async function change<T>(fn:(state:AuthState)=>T){
    for(let n=0;n<8;n++){
      const {batch,revision}=await db.load();
      const state=batch.auth??={sent:[]};
      const result=fn(state);
      if(await db.save(batch,revision))return result;
    }
    throw Error("Busy");
  }
  async function call(sid?:string,code?:string){
    if(!enabled(e)||e.HELLODROP_SMS_ALLOWLIST!==to||e.HD_VERIFY_SERVICE!==service)throw Error("Disabled");
    const url="https://verify.twilio.com/v2/Services/"+service+(sid?"/VerificationCheck":"/Verifications");
    const data=sid?new URLSearchParams({VerificationSid:sid,Code:code!}):new URLSearchParams({To:to,Channel:"sms"});
    const res=await transport(url,{method:"POST",redirect:"error",signal:AbortSignal.timeout(10000),body:data,
      headers:{Authorization:"Basic "+Buffer.from(e.TWILIO_ACCOUNT_SID+":"+e.TWILIO_AUTH_TOKEN).toString("base64")}});
    if(!res.ok)throw Error("Verification unavailable");
    const v=await res.json();
    if(v.account_sid!==e.TWILIO_ACCOUNT_SID||v.service_sid!==service||v.to!==to||
      v.channel!=="sms"||typeof v.sid!=="string"||!/^VE[a-f0-9]{32}$/i.test(v.sid)||
      (sid?v.sid!==sid||v.status!=="approved":v.status!=="pending"))throw Error("Not verified");
    return v.sid as string;
  }
  const proof=(session:string,visitor:string)=>digest(session+"."+visitor);
  async function start(session:string,phone:unknown){
    if(phone!==to)throw Error("Unavailable");
    const key=fresh(),browser=proof(session,key);
    await change(s=>{
      const now=clock();
      s.sent=s.sent.filter(t=>t>now-86400000);
      if(s.sent.length>=5||s.sent.some(t=>t>now-60000))throw Error("Limit");
      s.sent.push(now);s.challenge={owner:sessionId(e,session),browser,issued:now,attempts:0};
    });
    const sid=await call();
    await change(s=>{
      if(s.challenge?.browser!==browser)throw Error("Superseded");
      s.challenge.sid=sid;
    });
    return key;
  }
  async function finish(session:string,key:string,code:unknown){
    if(typeof code!=="string"||!/^\d{4,10}$/.test(code))throw Error("Code required");
    const browser=proof(session,key);
    const current=(s:AuthState)=>{
      const c=s.challenge;
      if(!c?.sid||c.browser!==browser||clock()<c.issued||clock()-c.issued>=300000)throw Error("Expired");
      return c;
    };
    const sid=await change(s=>{
      const c=current(s);
      if(c.attempts>=5)throw Error("Limit");
      c.attempts++;
      return c.sid!;
    });
    await call(sid,code);
    const until=String(clock()+lifetime);
    await change(s=>{
      current(s);delete s.challenge;
      const grants=s.grants??={};
      for(const [k,v] of Object.entries(grants))if(v.until<=clock())delete grants[k];
      grants[sessionId(e,session)]={browser,until:Number(until)};
    });
    return until+"."+digest("verified:"+browser+":"+until);
  }
  async function passes(session:string,key:string,grant:string){
    const until=grant.split(".")[0];
    if(!/^\d{13}$/.test(until)||Number(until)<=clock()||Number(until)>clock()+lifetime||
      grant!==until+"."+digest("verified:"+proof(session,key)+":"+until))throw Error("Verify first");
    const {batch}=await db.load();
    const record=batch.auth?.grants?.[sessionId(e,session)];
    if(!record||record.browser!==proof(session,key)||record.until!==Number(until))throw Error("Verify first");
    const end=pickupEnd(batch);
    if(!batch.opened||batch.cancelled||clock()<batch.opened||clock()>=end)return [];
    return batch.orders.filter(o=>o.phone==="+12025550197"&&o.paid&&o.code&&!o.used&&!o.refund&&!o.stripe?.refundDue)
      .map(o=>({code:o.code!,units:o.units,until:end}));
  }
  return {start,finish,passes};
}
function sessionId(e:EnvLike,session:string){
  return createHmac("sha256",e.HD_REHEARSAL_KEY!).update("verification-session:"+session).digest("hex");
}
// Sign-out must work while the SMS provider is disabled or unavailable.
export async function revoke(db:Store,e:EnvLike,session:string){
  const id=sessionId(e,session);
  for(let i=0;i<8;i++){
    const {batch,revision}=await db.load();
    const state=batch.auth;
    if(!state||(!state.grants?.[id]&&state.challenge?.owner!==id))return;
    if(state.grants)delete state.grants[id];
    if(state.challenge?.owner===id)delete state.challenge;
    if(await db.save(batch,revision))return;
  }
  throw Error("Busy");
}
