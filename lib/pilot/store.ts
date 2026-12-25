import {initial,type Store} from "./run";
import {simulation} from "../simulation/config";
const local=globalThis as typeof globalThis & {hdPilot?:Awaited<ReturnType<Store["load"]>>};
const loopback:Store={
  async load(){return structuredClone(local.hdPilot??{batch:initial(),revision:0});},
  async save(batch,revision){
    if((local.hdPilot?.revision??0)!==revision)return false;
    local.hdPilot={batch:structuredClone(batch),revision:revision+1};
    return true;
  }
};
export function pilotStore():Store{
  const mode=simulation(process.env);
  if(process.env.HD_PILOT!=="1")throw Error("Inactive");
  if(mode==="loopback")return loopback;
  const key=process.env.HD_PILOT_SERVER;
  const apikey=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if(mode!=="pilot"||!key||!apikey)throw Error("Inactive");
  const url=new URL("/rest/v1/hd_pilot_runs?id=eq.1",process.env.NEXT_PUBLIC_SUPABASE_URL);
  const headers={apikey,"x-hd-pilot":key,"Content-Type":"application/json",Prefer:"return=representation"};
  async function request(query:string,body?:string){
    const r=await fetch(url.href+query,{headers,cache:"no-store",redirect:"error",method:body?"PATCH":"GET",
      signal:AbortSignal.timeout(6000),body});
    if(!r.ok)throw Error("Storage unavailable");
    const rows=await r.json();
    if(!Array.isArray(rows)||rows.length>1)throw Error("Invalid response");
    return rows[0];
  }
  return {
    async load(){
      const row=await request("&select=revision,batch");
      if(!Number.isSafeInteger(row?.revision)||!Array.isArray(row?.batch?.orders))throw Error("No inventory");
      return row;
    },
    async save(batch,revision){
      const row=await request("&select=revision&revision=eq."+revision,JSON.stringify({batch,revision:revision+1}));
      return row?.revision===revision+1;
    }
  };
}
