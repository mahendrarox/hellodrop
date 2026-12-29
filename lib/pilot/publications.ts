import type {EnvLike} from "../env/guards";
import {hostedRun,hostedCardOperator} from "../simulation/setup-access";
import {ready} from "./stripe";
import {catalog} from "./catalog";
import {runDatabase} from "./studio-run";

// Keep the old pin-only deployments intact. Incoming IDs can select only
// versions which the publication function returned from this workspace.
export function catalogScope(env:EnvLike,host:string,operator=false){
 return env.HD_CATALOG_TEST==="1"&&ready(env)&&env.HD_STUDIO_STRIPE_RUN===undefined&&
  env.HD_STUDIO_RUN===undefined&&env.HD_CUSTOMER_REHEARSAL_V2===undefined&&
  (operator?hostedCardOperator(env,host):hostedRun(env,host));
}
export async function publications(host:string,operator=false){
 if(!catalogScope(process.env,host,operator))throw Error("Publication scope unavailable");
 return catalog(await runDatabase());
}
export async function publication(host:string,target:unknown,operator=false){
 if(typeof target!=="string"||target.length>48)return;
 return (await publications(host,operator)).find(item=>item.version===target);
}
export async function marketCards(host:string,area?:unknown,slug?:unknown){
 const direct=slug!==undefined;
 const entries=(await publications(host)).filter(entry=>direct?
   "drop-"+entry.version.replace(":","-")===slug:entry.selling);
 const now=Date.now();
 const slides=await Promise.all(entries.map(async entry=>{
   // An earlier buyer can still return when a founder pauses new sales.
   const view=await entry.source.card(direct,now,!direct);
   if(!view?.studioSeller||direct&&view.studioSeller.area.slug!==area)return;
   return {...view.studioSeller,drops:[{run:view.run,drop:view.drop}]};
 }));
 return slides.filter(slide=>slide!==undefined);
}
