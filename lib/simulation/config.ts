import {assertStartupSafety,type EnvLike} from "../env/guards";

export function simulation(env:EnvLike){
  try{
    if(env.HELLODROP_ENV!=="staging"||env.HELLODROP_ALLOW_SMS!=="false"||
       (env.LIVE_PAYMENTS??"off")!=="off"||env.STRIPE_SECRET_KEY!==undefined||
       !/^[a-f0-9]{64}$/.test(env.HD_REHEARSAL_KEY??""))return;
    const {supabaseRef}=assertStartupSafety(env);
    if(env.VERCEL_ENV==="preview"&&env.VERCEL_GIT_COMMIT_REF==="delivery/issue-395"&&
       env.BLOB_STORE_ID&&supabaseRef===env.HELLODROP_STAGING_SUPABASE_REF)return "blob";
    if(!env.VERCEL&&!env.VERCEL_ENV&&!env.VERCEL_URL&&env.HD_LOOPBACK_TEST==="1"&&
       supabaseRef==="local:127.0.0.1")return "loopback";
  }catch{return;}
}
