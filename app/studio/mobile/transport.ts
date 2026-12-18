import {applyPractice,emptyPractice,projectBoard,type Practice} from "../../../lib/studio/review";
import type {Board} from "../../../lib/studio/planner";

// This browser-only scratchpad can never be replayed as an authorized action.
const key="hellodrop.studio.mobile.samples.v1";
export function mobileTransport(){
  let storage:"unknown"|"device"|"cloud"="unknown";
  return async(op:string,input:object={}):Promise<Board&{device?:boolean}>=>{
    if(storage==="device"&&op!=="board"){
      if(!navigator.locks)throw Error("Open in Safari to save sample drafts safely.");
      return navigator.locks.request(key,async()=>{
        const now=new Date().toISOString();
        const previous:Practice=JSON.parse(localStorage.getItem(key)??"null")??emptyPractice();
        const next=applyPractice(previous,op,input as Record<string,unknown>,now);
        localStorage.setItem(key,JSON.stringify(next));
        return {...projectBoard(next,now),device:true};
      });
    }
    const res=await fetch("/studio/mobile/board",{method:"POST",cache:"no-store",redirect:"error",
      headers:{"Content-Type":"application/json","X-Studio-Request":"mobile"},body:JSON.stringify({op,input})});
    if(!res.headers.get("content-type")?.includes("application/json"))throw Error("Reload to sign in to staging again.");
    const data=await res.json();
    if(!res.ok)throw Error(data.error||"Reload to sign in to staging again.");
    if(data.device){
      if(storage==="cloud")throw Error("Sync interrupted. Reload to reconnect.");
      storage="device";
      return {...projectBoard(JSON.parse(localStorage.getItem(key)??"null")??emptyPractice(),data.now),device:true};
    }
    if(storage==="device")throw Error("Shared storage connected. Reload to open shared drafts.");
    storage="cloud";
    return data;
  };
}
