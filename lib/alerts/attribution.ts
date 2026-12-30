import {timingSafeEqual} from "node:crypto";
import {mac} from "../pilot/ticket";
import {isCreator,type Creator} from "../pilot/run";
export const referralCookie=(local:boolean)=>(local?"":"__Host-")+"hd-alert-ref";
export function referral(creator:Creator,buyer:string,until=Date.now()+86400000){
  const body=creator+"."+until;
  return body+"."+mac("alerts-visit:"+buyer+":"+body);
}
export function referredBy(raw:string|undefined,buyer:string|undefined){
  if(!buyer||!raw||!/^(maya|leo)\.\d{13}\.[a-f0-9]{64}$/.test(raw))return "";
  const [creator,until]=raw.split(".");
  return isCreator(creator)&&Number(until)>Date.now()&&
    timingSafeEqual(Buffer.from(raw),Buffer.from(referral(creator,buyer,Number(until))))?creator:"";
}
