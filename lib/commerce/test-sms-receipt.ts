// Local exercise for the leased test queue. No HTTP handler or network transport.
// Only the trusted test harness can pass a lease and a simulated receipt.
import twilio from "twilio";
import type {paymentCandidate} from "./payment-pass-candidate";
import {passUrl} from "./private-pass";
import {fixturePhone} from "./direct-checkout";
import {assertTransactionalSmsAllowed,type EnvLike} from "../env/guards";
import {stagingEnabled} from "../env/staging-switch";

type Queue=Pick<ReturnType<typeof paymentCandidate>,"leaseDelivery"|"finishDelivery"|"pass">&{
  current:(lease:Readonly<Lease>)=>Promise<boolean>;
};
type Lease=NonNullable<Awaited<ReturnType<Queue["leaseDelivery"]>>>;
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
export async function exercisePassSms(queue:Queue,input:Lease,env:EnvLike,
  options:{optedOut:boolean;account:string;signingKey:string;messageId:string}){
  const lease=Object.freeze({...input});
  const {account,signingKey,messageId}=options;
  gate(env,lease);
  requireTest(/^AC[0-9a-f]{32}$/i.test(account)&&signingKey.length>=32&&sid.test(messageId));
  if(options.optedOut===true)return {fallback:"screen-and-email"} as const;
  requireTest(options.optedOut===false&&await queue.current(lease));
  const pass=await queue.pass(lease.token);
  requireTest(pass&&typeof pass==="object"&&"available" in pass&&pass.available===true);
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
    if(!await queue.current(lease))return "unchanged";
    const ok=await queue.finishDelivery(lease.attemptId,lease.leaseId,status==="delivered");
    return !ok?"unchanged":status==="delivered"?"delivered":"failed";
  }
  return {form,receive} as const;
}
