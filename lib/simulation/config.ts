import {enabled} from "../pilot/verify";
import {ready} from "../pilot/stripe";
import {assertStartupSafety,type EnvLike} from "../env/guards";

export function simulation(env:EnvLike){
  try{
    const test=["delivery/issue-401","delivery/issue-403","delivery/issue-405","delivery/issue-407"].includes(env.VERCEL_GIT_COMMIT_REF??"")&&ready(env);
    if(!test&&(env.HD_STRIPE_TEST!==undefined||env.STRIPE_SECRET_KEY!==undefined||env.HD_TEST_WEBHOOK!==undefined))return;
    if(env.HELLODROP_ENV!=="staging"||(env.HELLODROP_ALLOW_SMS!=="false"&&!enabled(env))||
       (env.LIVE_PAYMENTS??"off")!=="off"||
       !/^[a-f0-9]{64}$/.test(env.HD_REHEARSAL_KEY??""))return;
    const {supabaseRef}=assertStartupSafety(env);
    if(env.VERCEL_ENV==="preview"&&["delivery/issue-399","delivery/issue-401","delivery/issue-403","delivery/issue-405","delivery/issue-407","delivery/issue-409","delivery/issue-411","delivery/issue-417","delivery/issue-419","delivery/issue-421","delivery/issue-423"].includes(env.VERCEL_GIT_COMMIT_REF??"")&&
       env.HD_PILOT==="1"&&/^[a-f0-9]{64}$/.test(env.HD_PILOT_SERVER??"")&&
       env.HD_PILOT_SERVER!==env.HD_REHEARSAL_KEY&&env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY&&
       supabaseRef===env.HELLODROP_STAGING_SUPABASE_REF)return "pilot";
    if(env.VERCEL_ENV==="preview"&&env.VERCEL_GIT_COMMIT_REF==="delivery/issue-397"&&
       env.BLOB_STORE_ID&&supabaseRef===env.HELLODROP_STAGING_SUPABASE_REF)return "blob";
    if(!env.VERCEL&&!env.VERCEL_ENV&&!env.VERCEL_URL&&env.HD_LOOPBACK_TEST==="1"&&
       supabaseRef==="local:127.0.0.1")return "loopback";
  }catch{return;}
}
