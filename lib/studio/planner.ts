// #296 RD-03. Central wall time is converted only on the server. A browser's
// locale, time zone and clock do not determine when the run opens.
import {PICKUP_TIMEZONE,parseMoneyToCents,existsInPickupZone} from "../drops/drop";
export const allergens=["milk","egg","wheat","soy","peanut","tree nut","fish","shellfish","sesame","None declared"];
export type Run={
  id:string;version:string;revision:string;slug:string;name:string;description:string;includes:string[];
  allergens:string[];price:number;quantity:number;opens:string;closes:string;start:string;end:string;prep:number;
  video:string;poster:string;processing:number|null;confirmed:boolean;approved:boolean;cancelled:boolean
};
export type Board={restaurant:string;area:string;role:"admin"|"restaurant";active:boolean;now:string;
  rate:number;creator:number|null;runs:Run[]};
export const estimate=(rate:number,price:number,creator:number,processing:number)=>
  Math.round(rate*price/100)-creator-processing;
const wall=new Intl.DateTimeFormat("en-US",{timeZone:PICKUP_TIMEZONE,hourCycle:"h23",
  year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit"});
export function central(iso:string){
  const p=Object.fromEntries(wall.formatToParts(new Date(iso)).map(part=>[part.type,part.value]));
  return p.year+"-"+p.month+"-"+p.day+"T"+p.hour+":"+p.minute;
}
export function nextPickup(now:string){
  const d=new Date(central(now).slice(0,10)+"T00:00:00Z");
  // Give the pilot at least a full day to complete both reviews.
  d.setUTCDate(d.getUTCDate()+2);
  d.setUTCDate(d.getUTCDate()+(4-d.getUTCDay()+7)%7);
  const thursday=d.toISOString().slice(0,10);
  d.setUTCDate(d.getUTCDate()+1);
  const friday=d.toISOString().slice(0,10);
  return {opens:thursday+"T12:00",closes:friday+"T14:00",start:friday+"T17:00",end:friday+"T20:00"};
}
export class PlannerError extends Error {}
function instant(s:string,label:string){
  const [date,time]=s.split("T");
  if(!/^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d$/.test(s)||!existsInPickupZone(date,time))
    throw new PlannerError(label+" must be a valid Central time.");
  const matches=[5,6].map(h=>new Date(Date.parse(s+"Z")+h*3600000).toISOString()).filter(t=>central(t)===s);
  if(matches.length!==1)throw new PlannerError(label+" occurs twice. Choose a different hour.");
  return matches[0];
}
type Input=Record<string,unknown>;
const str=(v:unknown)=>typeof v==="string"?v.trim():"";
function keys(value:Input,allowed:string[]){
  if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).some(k=>!allowed.includes(k)))
    throw new PlannerError("Unexpected fields in request.");
}
function uuid(value:unknown){
  if(!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(str(value)))throw new PlannerError("Invalid identifier.");
  return str(value);
}
function version(input:Input){
  const revision=str(input.revision);
  if(!Number.isFinite(Date.parse(revision)))throw new PlannerError("Refresh the run.");
  return {id:uuid(input.id),version:uuid(input.version),revision};
}
export function draft(input:Input){
  keys(input,["request","name","description","includes","allergens","price","quantity","opens","closes","start",
    "end","prep","media","processing","id","revision","version"]);
  const name=str(input.name),description=str(input.description);
  if(!name||name.length>28||name.split(/\s+/).length>4||/[!$]/.test(name)||name===name.toUpperCase())
    throw new PlannerError("Dish name needs 1–4 words and up to 28 characters. Avoid all caps, ! and $.");
  if(!description||description.length>120)throw new PlannerError("Description needs 1–120 characters.");
  const includes=str(input.includes).split(",").map(x=>x.trim());
  if(includes.some(x=>!x||x.length>80)||includes.length>12)throw new PlannerError("List 1–12 included items separated by commas.");
  const selected=input.allergens;
  if(!Array.isArray(selected)||!selected.length||selected.some(a=>!allergens.includes(a))||
    new Set(selected).size!==selected.length||(selected.includes("None declared")&&selected.length>1))
    throw new PlannerError("Select allergens or choose None declared on its own.");
  const price=parseMoneyToCents(str(input.price)),processing=parseMoneyToCents(str(input.processing));
  if(!price||price%100||price<500||price>20000)throw new PlannerError("Price must be $5–$200 in whole dollars.");
  if(processing===null||processing>20000)throw new PlannerError("Processing cost must be $0–$200 per claim.");
  const integer=(value:unknown)=>typeof value==="number"?value:/^\d+$/.test(str(value))?Number(value):NaN;
  const quantity=integer(input.quantity),prep=integer(input.prep);
  if(!Number.isInteger(quantity)||quantity<5||quantity>500)throw new PlannerError("Quantity must be 5–500 whole units.");
  if((typeof input.prep!=="number"&&!str(input.prep))||!Number.isInteger(prep)||prep<0||prep>1440)
    throw new PlannerError("Prep time must be 0–1440 minutes.");
  const opens=instant(str(input.opens),"Opening"),closes=instant(str(input.closes),"Cutoff");
  const start=instant(str(input.start),"Pickup start"),end=instant(str(input.end),"Pickup end");
  if(opens>=closes)throw new PlannerError("Cutoff must follow the opening.");
  if(Date.parse(start)-Date.parse(closes)<(prep+15)*60000)throw new PlannerError("Leave prep time plus 15 minutes before pickup.");
  if(end<=start||str(input.start).slice(0,10)!==str(input.end).slice(0,10))throw new PlannerError("End pickup later on the same day.");
  const media=str(input.media);
  if(!["biryani","taco"].includes(media))throw new PlannerError("Choose an available preview video.");
  return {name,description,includes,allergens:selected,price,processing,quantity,prep,opens,closes,start,end,media,
    ...(input.id===undefined?{}:version(input))};
}
type Query=<T>(sql:string,params:unknown[])=>Promise<{rows:T[]}>;
// Authenticated context is supplied once by the private transport, never by a form.
export function planner(query:Query,session:string,restaurant:string){
  const scope=[session,restaurant];
  return {
    async board(){
      return (await query<{board:Board}>("select hd_inventory.studio_board($1,$2) board",scope)).rows[0].board;
    },
    async save(input:Input){
      const payload=draft(input);
      return (await query<{id:string}>("select hd_inventory.studio_save($1,$2,$3,$4) id",
        [...scope,uuid(input.request),JSON.stringify(payload)])).rows[0].id;
    },
    async decide(input:Input){
      keys(input,["id","version","revision","expected","note"]);
      const v=version(input),note=str(input.note);
      if(note.length>300)throw new PlannerError("Budget note must fit in 300 characters.");
      if(input.expected!==null&&!Number.isSafeInteger(input.expected))throw new PlannerError("Review the current contribution.");
      await query("select hd_inventory.studio_decide($1,$2,$3,$4,$5,$6,$7)",
        [...scope,v.id,v.version,v.revision,input.expected,note||null]);
    }
  };
}
