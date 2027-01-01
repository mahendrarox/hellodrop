import {exactArea} from "../drops/private-path";
import type {EnvLike} from "../env/guards";
import {hostedRun,hostedCardOperator} from "../simulation/setup-access";
import {ready} from "./stripe";
import {catalog} from "./catalog";
import {runDatabase} from "./studio-run";
import {groupMarketPacks} from "../feed/market-packs";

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
export async function marketCards(host:string,area?:unknown,slug?:unknown,includeInactive=false){
 const direct=slug!==undefined,entries=await publications(host),now=Date.now();
 const slides=await Promise.all(entries.map(async entry=>{
   const view=await entry.source.card(true,now,true,true);
   if(!view?.studioSeller||direct&&!exactArea(area,view.studioSeller.area.slug))return;
   return {...view.studioSeller,drops:[{run:view.run,drop:view.drop}]};
 }));
 if(includeInactive&&!direct)return slides.flatMap(slide=>slide?[{...slide,selectedRun:slide.drops[0].run.id}]:[]);
 const grouped=groupMarketPacks(slides.filter(slide=>slide!==undefined),now,typeof slug==="string"?slug:undefined);
 if(!direct||grouped.length)return grouped;
 // A stopped or earlier approved revision remains reachable by its exact
 // permalink for payment recovery, but must not reappear in discovery.
 const selected=entries.find(entry=>"drop-"+entry.version.replace(":","-")===slug);
 const view=await selected?.source.card(true,now,false);
 return view?.studioSeller&&exactArea(area,view.studioSeller.area.slug)?
   [{...view.studioSeller,drops:[{run:view.run,drop:view.drop}],selectedRun:view.run.id}]:[];
}
