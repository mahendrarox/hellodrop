import {createHmac,timingSafeEqual} from "node:crypto";
import {guests,seatingLine,serving} from "../drops/dine-in";
import {pickupEnd,type Batch,type Order} from "./run";

// The public Drop revision routes the read. Only a host-bound, order-specific
// capability can authorize it. Neither a reference nor a pickup code can.
export function passToken(key:string,host:string,version:string,order:Order){
  const proof=createHmac("sha256",key).update(JSON.stringify(
    ["private-staging-pass-v1",host,version,order.id,order.paid,order.buyer])).digest("base64url");
  const body=version+"."+proof;
  return body+"."+seal(key,host,body);
}
function seal(key:string,host:string,body:string){
  return createHmac("sha256",key).update("private-pass-route-v1:"+host+":"+body).digest("base64url");
}
export function validEnvelope(token:string,key:string,host:string){
  if(!/^[-0-9a-f]{36}:[1-9]\d{0,8}\.[\w-]{43}\.[\w-]{43}$/.test(token))return false;
  return timingSafeEqual(Buffer.from(token.slice(-43)),Buffer.from(seal(key,host,token.slice(0,-44))));
}
export function passState(run:Batch,o:Order,now:number){
  if(!o.paid||!o.code||!o.pickupCode||!run.practice)return;
  const words=serving(run.practice.dineIn);
  if(o.refund)return {status:"Refunded"} as const;
  if(o.stripe?.refundDue)return {status:"Refund pending"} as const;
  if(o.used)return {status:words.used} as const;
  if(run.cancelled)return {status:"Cancelled"} as const;
  if(now>=pickupEnd(run))return {status:words.ended} as const;
  return {status:"Paid",reference:o.id.slice(-8),pickup:o.pickupCode,code:o.code,
    name:run.practice.name,seller:run.practice.seller,address:run.practice.address,
    units:o.units,window:words.window,instructions:words.instructions,ended:words.ended,
    seating:run.practice.dineIn?guests(o.units*run.practice.feeds)+". "+seatingLine:undefined,start:run.pickupSlot?.start,end:pickupEnd(run)} as const;
}
export function openPass(run:Batch,token:string,key:string,host:string,now:number){
  const supplied=Buffer.from(token);
  for(const o of run.orders){
    if(!o.paid)continue;
    const expected=Buffer.from(passToken(key,host,run.version,o));
    if(supplied.length===expected.length&&timingSafeEqual(supplied,expected))return passState(run,o,now);
  }
}
