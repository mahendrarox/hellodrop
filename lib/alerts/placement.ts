import {nextDropWordingVersion} from "../pilot/next-drop";

export const situations = ["checkout","problem","purchased","open","sold_out","closed","held","stopped",
  "gone","homepage","empty","empty_tab","passes","failed","info","internal","alerts"] as const;
export type Situation = typeof situations[number];
export function placement(situation: Situation, joined=false, pass=false) {
  const hidden = situation==="internal" || situation==="problem";
  const form = hidden || situation==="open" || situation==="info" ? "none" :
    situation==="alerts" ? "full" : joined ? "none" :
    situation==="checkout" ? "optional" : situation==="purchased" ? "afterPass" : "full";
  return {
    form,
    corner: hidden ? null : pass ? "passes" : joined || situation==="alerts" ? null : "alerts",
    confirmation: joined && ["sold_out","closed","empty"].includes(situation),
    home: ["sold_out","closed","stopped","gone","empty_tab"].includes(situation),
  } as const;
}
export const alertRadiusMiles=25; // Future delivery only. Never filter the feed by this value.
export const generalCopy = {
  intro:"Local meals. Prepaid. Pick up or dine in.",
  promise:"Limited quantities. Prepaid. Pick up or dine in.",
  description:"Limited, prepaid food Drops. Pick up or dine in.",
  short:"Prepaid. Pick up or dine in.",
};
export function fulfillment(type:"pickup"|"dine_in"|"both"="pickup",usedAs?:"pickup"|"dine_in") {
  const used=usedAs??type;
  return {
    window:type==="pickup"?"Pickup":type==="dine_in"?"Dine in":"Pickup or dine in",
    instructions:type==="pickup"?"Show this code at pickup":type==="dine_in"?"Show this code when you arrive":"Show this code at the restaurant",
    used:used==="dine_in"?"Dined in":used==="pickup"?"Picked up":"Used",
    ended:type==="pickup"?"Pickup ended":type==="dine_in"?"Dine-in ended":"This Drop ended"
  };
}
export const successText="You're on the DropList! We'll text you when the next Drop opens.";
export const retryText="Couldn't save. Your number is still here. Try again.";
export const limitedText="Too many tries. Wait a minute and try again.";
export type Entry={phone:string;zip:string;consent:boolean;version:string;localZip:boolean};
export function validateEntry(input:Entry) {
  const phone=input.phone.trim().replace(/[\s().-]/g,"").replace(/^\+1/,"").replace(/^1(?=\d{10}$)/,"");
  if(!phone)return {field:"phone",error:"Enter your mobile number"} as const;
  if(/^\d{1,9}$/.test(phone))return {field:"phone",error:(10-phone.length)+(phone.length===9?" more digit needed":" more digits needed")} as const;
  if(!/^(202|214|972)55501\d{2}$/.test(phone))return {field:"phone",error:"Check this number"} as const;
  if((input.localZip||input.zip)&&!/^(?!00000)\d{5}$/.test(input.zip))return {field:"zip",error:"Enter a 5-digit ZIP"} as const;
  if(input.consent!==true||input.version!==nextDropWordingVersion)return {field:"nextDrop",error:"Tick this box so we can text you"} as const;
  return {phone:"+1"+phone} as const;
}

type Alternative={id:string;name:string;opens_at:string;closes_at:string;cancelled_at?:string|null;initialAvailability?:string};
// Offer an open sibling ahead of the form. Never switch the selected order automatically.
export function openAlternative(state:Situation,current:string,runs:Alternative[],now:number){
  if(state!=="sold_out")return;
  return runs.find(r=>r.id!==current&&!r.cancelled_at&&r.initialAvailability==="open"&&
    Date.parse(r.opens_at)<=now&&now<Date.parse(r.closes_at));
}
