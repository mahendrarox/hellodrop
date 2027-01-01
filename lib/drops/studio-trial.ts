import type {EnvLike} from "../env/guards";
import {stagingEnabled} from "../env/staging-switch";
import {issues,isDraft} from "./setup";
import type {Saved} from "./studio-db";

// A second, narrower filter after the signed-in Studio setup gate.
export function practiceSafety(env:EnvLike){
  return stagingEnabled(env)&&env.LIVE_PAYMENTS==="off"&&env.HELLODROP_ALLOW_SMS==="false"&&
    (env.CLAIMS_PAUSED??"off")==="off"&&env.HD_STUDIO_SETUP==="1"&&
    [env.HD_STRIPE_TEST,env.STRIPE_SECRET_KEY,env.HD_VERIFY_PILOT,env.HD_TEST_WEBHOOK].every(v=>v===undefined);
}

// The hosted path uses a separate authenticated host guard. Parse only
// an exact UUID/revision pair; this is not evidence that the draft exists.
export function practiceSelection(id:unknown,test:unknown){
  if(typeof id!=="string"||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id)||
    typeof test!=="string"||!/^[1-9]\d{0,8}$/.test(test))return;
  return {id,revision:Number(test)};
}

// Keep the existing pinned local rehearsal until the new exercise is complete.
export function trialTarget(env:EnvLike){
  if(!practiceSafety(env))return;
  const target=env.HD_STUDIO_TRIAL;
  if(target&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}:[1-9]\d{0,8}$/.test(target))return target;
}
export function selectedTrial(target:string|undefined,id:unknown,test:unknown){
  if(typeof id!=="string"||typeof test!=="string"||!/^[1-9]\d{0,8}$/.test(test)||id+":"+test!==target)return;
  return {id,revision:Number(test)};
}
export function validTrial(row:Saved,now:number){
  return isDraft(row.draft)&&!issues(row.draft,now).some(Boolean);
}

export async function readPractice<T>(request:()=>Promise<Response>,accept:(value:T)=>boolean){
  try{
    const response=await request();
    if(response.status>=500||response.status===408||response.status===429)return {state:"retry"} as const;
    if(!response.ok)return {state:"stop"} as const;
    const row:T=await response.json();
    if(accept(row))return {state:"ok",row} as const;
    return {state:"stop"} as const;
  }catch{return {state:"retry"} as const;}
}
