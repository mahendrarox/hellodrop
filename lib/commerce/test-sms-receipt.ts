// Local exercise for the leased test queue. No HTTP handler or network transport.
// Only the trusted test harness can pass a lease and a simulated receipt.
import twilio from "twilio";
import type {PGlite} from "@electric-sql/pglite";
import {paymentCandidate} from "./payment-pass-candidate";
import {passUrl} from "./private-pass";
import {fixturePhone} from "./direct-checkout";
import {assertTransactionalSmsAllowed,type EnvLike} from "../env/guards";
import {stagingEnabled} from "../env/staging-switch";

type Lease=NonNullable<Awaited<ReturnType<ReturnType<typeof paymentCandidate>["leaseDelivery"]>>>;

// Only the disposable PGlite exercise uses these direct table operations.
// Bind and lock the current job and recipient before each state transition.
async function checkAttempt(db:PGlite,lease:Lease,action:"prepare"|"skip"|"delivered"|"failed"){
  return db.transaction(async tx=>{
    const locked=await tx.query<{claim_id:string}>(`select j.claim_id from hd_inventory.pass_delivery_jobs j
      join hd_inventory.pass_delivery_attempts a using(claim_id,step)
      join hd_inventory.claims c on c.id=j.claim_id
      join hd_inventory.private_passes p on p.claim_id=j.claim_id
      where j.result='pending' and j.lease_id=$1 and a.finished_at is null
        and a.attempt_id=$2 and a.channel='sms' and c.phone=$3 and p.token=$4
      for update of j,a,c,p`,[lease.leaseId,lease.attemptId,lease.destination,lease.token]);
    if(locked.rows.length!==1)return false;
    const worker=paymentCandidate({query:(sql,args)=>tx.query(sql,args)});
    if(action==="prepare"){
      const pass=await worker.pass(lease.token);
      requireTest(pass&&typeof pass==="object"&&"available" in pass&&pass.available===true);
    }
    const current=await tx.query("select 1 from hd_inventory.pass_delivery_jobs where lease_id=$1 and claim_id=$2 and lease_until>clock_timestamp()",[lease.leaseId,locked.rows[0].claim_id]);
    if(current.rows.length!==1)return false;
    if(action==="prepare")return true;
    if(!await worker.finishDelivery(lease.attemptId,lease.leaseId,action==="delivered"))return false;
    if(action==="skip"){
      // Finish the current attempt, bypass all remaining SMS retries and
      // let the existing queue handle email or record a missing-email incident.
      const moved=await tx.query(`update hd_inventory.pass_delivery_jobs set step=4,next_at=clock_timestamp()
        where claim_id=$1 and result='pending' and lease_id is null returning step`,[locked.rows[0].claim_id]);
      requireTest(moved.rows.length===1);
    }
    return true;
  });
}
const host="https://staging-site.hellodrop.ai";
const sid=/^SM[0-9a-f]{32}$/i;
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
function requireTest(ok:unknown):asserts ok{
  if(!ok)throw Error("Test message refused");
}
function gate(env:EnvLike,lease:Lease){
  requireTest(stagingEnabled(env)&&env.VERCEL_ENV==="preview"&&env.LIVE_PAYMENTS==="off"&&
    env.HELLODROP_ALLOW_MARKETING_SMS!=="true"&&env.HELLODROP_ALLOW_AUTH_SMS!=="true"&&
    env.HELLODROP_SMS_ALLOWLIST===lease.destination&&lease.channel==="sms"&&
    fixturePhone(lease.destination)===lease.destination&&uuid.test(lease.attemptId)&&uuid.test(lease.leaseId));
  assertTransactionalSmsAllowed(lease.destination,env);
}
// Use the provider helper with the exact canonical URL and all signed values.
// No host header, forwarded URL or status from the browser is trusted.
function readForm(raw:string){
  requireTest(typeof raw==="string"&&raw.length>0&&Buffer.byteLength(raw)<=16384);
  const fields:Record<string,string>=Object.create(null);
  for(const [name,value] of new URLSearchParams(raw)){
    requireTest(/^[a-zA-Z][a-zA-Z0-9_]{0,99}$/.test(name)&&!Object.hasOwn(fields,name));
    fields[name]=value;
  }
  return fields;
}
export async function exercisePassSms(db:PGlite,input:Lease,env:EnvLike,
  options:{optedOut:boolean;account:string;signingKey:string;messageId:string}){
  const lease=Object.freeze({...input});
  const {account,signingKey,messageId}=options;
  gate(env,lease);
  requireTest(/^AC[0-9a-f]{32}$/i.test(account)&&signingKey.length>=32&&sid.test(messageId));
  if(options.optedOut===true){
    requireTest(await checkAttempt(db,lease,"skip"));
    return {fallback:"screen-and-email"} as const;
  }
  requireTest(options.optedOut===false&&await checkAttempt(db,lease,"prepare"));
  gate(env,lease);
  const callback=host+"/api/test-message-status/"+lease.attemptId+"/"+lease.leaseId;
  const form=new URLSearchParams({To:lease.destination,StatusCallback:callback,
    Body:"HelloDrop test. Your pickup pass: "+passUrl(host,lease.token,true)});
  // Simulated transport accepted the message. Only terminal provider evidence
  // can finish the job. The queue owns deduplication and stale-lease refusal.
  async function receive(raw:string,signature:string){
    const fields=readForm(raw);
    requireTest(typeof signature==="string"&&signature.length<=256&&
      twilio.validateRequest(signingKey,signature,callback,fields));
    requireTest(fields.AccountSid===account&&fields.MessageSid===messageId&&fields.To===lease.destination&&
      (!fields.SmsSid||fields.SmsSid===messageId)&&(!fields.SmsStatus||fields.SmsStatus===fields.MessageStatus));
    const status=fields.MessageStatus;
    if(["queued","accepted","scheduled","sending","sent"].includes(status))return "unchanged";
    requireTest(["failed","undelivered","delivered"].includes(status));
    const ok=await checkAttempt(db,lease,status==="delivered"?"delivered":"failed");
    return !ok?"unchanged":status==="delivered"?"delivered":"failed";
  }
  return {form,receive} as const;
}
