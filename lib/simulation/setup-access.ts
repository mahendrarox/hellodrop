import { ready } from "../pilot/stripe";
import { simulation } from "./config";
import { cookies, headers } from "next/headers";
import type { EnvLike } from "../env/guards";
import { access, cookieName, signedIn } from "./access";
import { stagingEnabled } from "../env/staging-switch";
import {practiceSafety} from "../drops/studio-trial";

export function canSetUp(env:EnvLike,host:string,readCookie:(name:string)=>string|undefined) {
  if (!stagingEnabled(env) || env.HD_STUDIO_SETUP!=="1") return false;
  const gate=access(host,env);
  if (typeof gate!=="object") return false;
  return signedIn(gate,"studio",readCookie(cookieName(gate,"studio")));
}

export function hostedStudio(env:EnvLike,host:string) {
  return host==="staging-studio.hellodrop.ai" && (env.HD_STUDIO_PASSWORD?.length??0)>=32 && hostedDatabase(env,env.HD_STUDIO_STRIPE_RUN!==undefined||env.HD_CATALOG_TEST==="1");
}
export function hostedRun(env:EnvLike,host:string) {
  return host==="staging-site.hellodrop.ai" && (env.HD_RUN_PASSWORD?.length??0)>=32 &&
    hostedDatabase(env,env.HD_STUDIO_STRIPE_RUN!==undefined||env.HD_CATALOG_TEST==="1");
}
export function hostedCardOperator(env:EnvLike,host:string){
  return host==="staging-studio.hellodrop.ai"&&(env.HD_RUN_PASSWORD?.length??0)>=32&&hostedDatabase(env,true);
}
function cardScope(env:EnvLike){
  return ready(env)&&(env.HD_CATALOG_TEST==="1"?env.HD_STUDIO_STRIPE_RUN===undefined:!!env.HD_STUDIO_STRIPE_RUN)&&env.HD_STUDIO_RUN===undefined&&
    env.HD_CUSTOMER_REHEARSAL_V2===undefined&&env.HD_CUSTOMER_REHEARSAL_BOOTSTRAP_VERSION===undefined&&
    env.HD_VERIFY_PILOT===undefined&&env.HD_SMS_PREVIEW===undefined&&env.HELLODROP_ALLOW_SMS==="false";
}
function hostedDatabase(env:EnvLike,card=false){
  return env.HD_STUDIO_SETUP==="1" &&
    env.VERCEL_ENV==="preview" && !!env.VERCEL_PROJECT_ID &&
    env.VERCEL_PROJECT_ID===env.HD_STUDIO_PROJECT_ID &&
    env.HD_LOOPBACK_TEST===undefined && (env.LIVE_PAYMENTS??"off")==="off" &&
    env.HELLODROP_ALLOW_SMS==="false" && (card?cardScope(env):!env.HD_STRIPE_TEST&&env.HD_STUDIO_STRIPE_RUN===undefined) &&
    env.HD_STUDIO_REF===env.HELLODROP_STAGING_SUPABASE_REF &&
    /^[a-z]{20}$/.test(env.HD_STUDIO_REF??"") &&
    /^aws-\d+-us-west-2\.pooler\.supabase\.com$/.test(env.HD_STUDIO_POOL??"") &&
    simulation(env)==="pilot";
}

export function hostedDraftRequest(env:EnvLike,host:string,method:string,origin:string|null){
  return hostedStudio(env,host) &&
    (method==="GET" || (["POST","PUT"].includes(method)&&origin==="https://"+host));
}

export async function setupAllowed() {
  const jar=await cookies();
  const host=(await headers()).get("host")??"";
  if(!hostedStudio(process.env,host) && (process.env.LIVE_PAYMENTS!=="off" || process.env.HD_LOOPBACK_TEST!=="1" || process.env.VERCEL || process.env.VERCEL_ENV || process.env.VERCEL_URL || process.env.VERCEL_PROJECT_ID)) return false;
  return canSetUp(process.env,host,name=>jar.get(name)?.value);
}

export function localDraftRequest(env:EnvLike,host:string,method:string,origin:string|null){
  return /^127\.0\.0\.1:\d+$/.test(host) && env.HD_STUDIO_SETUP==="1" &&
    env.LIVE_PAYMENTS==="off" && env.HD_LOOPBACK_TEST==="1" && !env.VERCEL_PROJECT_ID &&
    (method==="GET" || (["POST","PUT"].includes(method)&&origin==="http://"+host));
}

// #562: no per-draft environment pin. Both existing Studio gates must
// succeed, in addition to the narrower no-payment/no-message conditions.
export function canPracticeSavedDraft(env:EnvLike,host:string,readCookie:(name:string)=>string|undefined){
  return practiceSafety(env)&&hostedStudio(env,host)&&canSetUp(env,host,readCookie);
}
