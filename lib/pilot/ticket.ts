import {createHmac,timingSafeEqual} from "node:crypto";
import {newId,type Creator} from "./run";

export function mac(s:string){
  return createHmac("sha256",process.env.HD_REHEARSAL_KEY!).update(s).digest("hex");
}
export function ticket(creator:Creator,session:string){
  const id=Date.now()+"."+newId();
  return id+"."+mac("arrival:"+creator+":"+session+":"+id);
}
export function valid(t:unknown,creator:Creator,session:string){
  if(typeof t!=="string"||!/^\d{13}\.[a-f0-9]{32}\.[a-f0-9]{64}$/.test(t))return false;
  const [at,id,proof]=t.split(".");
  const age=Date.now()-Number(at);
  return age>=0&&age<90000&&timingSafeEqual(Buffer.from(proof),Buffer.from(mac("arrival:"+creator+":"+session+":"+at+"."+id)));
}
