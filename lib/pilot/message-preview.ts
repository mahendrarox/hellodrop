import type {Batch,Order} from "./run";
import {guests,seatingLine,serving} from "../drops/dine-in";

// Server-only projection of an already authorized rehearsal snapshot. No
// delivery, contact lookup, links, credentials or changes to stored orders.
export type MessageTerms={restaurant:string; name:string; dineIn?:boolean};
const zone="America/Chicago";
const date=new Intl.DateTimeFormat("en-US",{timeZone:zone,weekday:"short",month:"short",day:"numeric"});
const time=new Intl.DateTimeFormat("en-US",{timeZone:zone,hour:"numeric",minute:"2-digit"});
function pickup(b:Batch,units:number){
  const slot=b.pickupSlot,terms=b.messageTerms;
  if(!slot||!terms||!Number.isSafeInteger(units)||units<0||units>b.quantity||!(slot.end>slot.start))return;
  if(terms.dineIn&&!b.practice?.feeds)return;
  const seating=terms.dineIn&&b.practice?" "+guests(units*b.practice.feeds)+". "+seatingLine:"";
  return units+" x "+terms.name+" at "+terms.restaurant+". "+serving(terms.dineIn).window+" "+date.format(slot.start)+", "+
    time.format(slot.start)+" - "+time.format(slot.end)+" CT."+seating;
}
export function buyerPreview(b:Batch,o:Order,buyer:string,now:number){
  if(!buyer||o.buyer!==buyer||!b.orders.includes(o)||!o.paid||!o.code||o.used||o.refund||o.stripe||
    o.units<1||b.cancelled||!b.pickupSlot||now>=b.pickupSlot.end)return;
  const item=pickup(b,o.units);
  if(item)return "HelloDrop test. Paid for "+item+(b.messageTerms?.dineIn?" Show your pass when you arrive.":" Show your pass at pickup.");
}
export function kitchenPreview(b:Batch,now:number,cutoff:number){
  if(!b.opened||b.cancelled||!b.pickupSlot||!(now>=cutoff&&now<b.pickupSlot.end)||
    b.orders.some(o=>o.stripe||(!o.paid&&o.expires>now)))return;
  // Paid quantities belong to this run even when an early test handover
  // took place. Never use the pending-order count or historical orders.
  const units=b.orders.reduce((total,o)=>o.paid&&!o.refund?total+o.units:total,0);
  const item=pickup(b,units);
  if(item)return "HelloDrop test. Final count: "+item;
}
