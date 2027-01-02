import {pickupSlotText} from "../feed/face";
import {validStory} from "./story";
import {validPin,type Pin} from "./restaurant-pin";
import {maxPriceDollars,maxStockUnits} from "./limits";
import { occasionError } from "./occasion";
import { quote, type Tax } from "../money/calculator";

export const allergens = ["Milk","Egg","Wheat","Soy","Peanut","Tree nut","Fish","Shellfish","Sesame","None declared"] as const;
export type Allergen = typeof allergens[number];
export type PayMode="none"|"fixed"|"percent";
export type Draft = {
  restaurantPin?:Pin|null;
  story?:string; occasion?:string; cuisine?:"Indian"|""; format?:"pickup"|"dine_in";
  address:string; city:string; poster:string; video:string; opens:string; cutoff:string;
  commission:string; feeMode:"none"|"drop"|"order"; fee:string;
  newPay:PayMode; newRate:string; returningPay:PayMode; returningRate:string;
  refundStripe:"restaurant"|"helloDrop";
  restaurant:string; name:string; contents:string; feeds:string; contains:Allergen[];
  price:string; stock:string; unit:string; plural:string; limit:string;
  date:string; start:string; end:string; prep:string; phone:string;
  tax:string; mode:Tax["mode"]; remitter:"restaurant"|"helloDrop";
};
export const empty:Draft = {
  address:"",city:"",poster:"",video:"",opens:"",cutoff:"",
  commission:"15",feeMode:"none",fee:"",newPay:"none",newRate:"",
  returningPay:"none",returningRate:"",refundStripe:"helloDrop",
  restaurant:"", name:"", contents:"", feeds:"", contains:[],
  price:"", stock:"", unit:"order", plural:"orders", limit:"4",
  date:"", start:"", end:"", prep:"", phone:"",
  tax:"", mode:"added", remitter:"restaurant"
};

export function toggle(values:Allergen[], value:Allergen):Allergen[] {
  if (values.includes(value)) return values.filter(v=>v!==value);
  return value==="None declared" ? [value] : [...values.filter(v=>v!=="None declared"),value];
}
const clock = new Intl.DateTimeFormat("en-US", {
  timeZone:"America/Chicago", year:"numeric", month:"2-digit", day:"2-digit",
  hour:"2-digit", minute:"2-digit", hourCycle:"h23"
});
// A wall time must select exactly one instant. Never guess in the fall DST overlap.
export function instant(date:string, time:string) {
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || !/^\d\d:\d\d$/.test(time)) return null;
  const wall = date+"T"+time;
  const base = Date.parse(wall+":00Z");
  if(!Number.isFinite(base)) return null;
  const matches = [5,6].map(hours=>base+hours*3600000).filter(ms=>{
    const p=Object.fromEntries(clock.formatToParts(ms).map(part=>[part.type,part.value]));
    return p.year+"-"+p.month+"-"+p.day+"T"+p.hour+":"+p.minute===wall;
  });
  return matches.length===1 ? matches[0] : null;
}
function whole(s:string,min:number,max:number) {
  return /^(?:0|[1-9]\d*)$/.test(s) && +s>=min && +s<=max;
}
export function latestCutoff(d:Draft) {
  const start=instant(d.date,d.start);
  return start!==null && whole(d.prep,0,1440) ? start-(Number(d.prep)+15)*60000 : null;
}
export function draftWindow(d:{date:string;start:string;end:string}){
  const a=instant(d.date,d.start),b=instant(d.date,d.end);
  return a!=null&&b!=null&&b>a?pickupSlotText(a,b,"America/Chicago"):"";
}
export function priceFor(d:Draft,qty:number) {
  if (!whole(d.price,5,maxPriceDollars) || !whole(d.limit,1,4) || !Number.isInteger(qty) ||
      qty<1 || qty>Number(d.limit) || !/^\d{1,3}(\.\d{1,2})?$/.test(d.tax) || +d.tax>100) return null;
  const [pct,frac=""]=d.tax.split(".");
  return quote(+d.price*100,qty,{rate:Number(pct)*100+Number(frac.padEnd(2,"0")),mode:d.mode});
}
export function localTime(value:string){
  const [date,time,extra]=value.split("T");
  return time&&!extra ? instant(date,time) : null;
}
export function closeTime(d:Draft){return d.cutoff?localTime(d.cutoff):latestCutoff(d);}
export function decimal(raw:string,max:number){
  if(!/^(0|[1-9]\d{0,4})(\.\d{1,2})?$/.test(raw))return null;
  const [a,b=""]=raw.split(".");
  const n=Number(a)*100+Number(b.padEnd(2,"0"));
  return n<=max*100?n:null;
}
export function moneyError(d:Draft){
  if(decimal(d.tax,100)===null)return "Enter a tax rate from 0 to 100 with at most two decimals.";
  if(decimal(d.commission,100)===null)return "Enter a commission from 0 to 100 with at most two decimals.";
  if(d.feeMode!=="none"&&decimal(d.fee,99999)===null)return "Enter the restaurant fee in dollars.";
  for(const kind of ["new","returning"] as const){
    const mode=d[kind==="new"?"newPay":"returningPay"];
    const rate=d[kind==="new"?"newRate":"returningRate"];
    if(mode!=="none"&&decimal(rate,mode==="percent"?100:99999)===null)
      return "Check the "+kind+" customer influencer "+(mode==="fixed"?"amount.":"percentage (0–100).");
  }
  return "";
}

// Incomplete fields can be saved. Only the exact draft keys are accepted;
// financial results, permissions and approvals never come from the browser.
export function isDraft(input:unknown):input is Draft {
  if(!input||typeof input!=="object"||Array.isArray(input))return false;
  const d=input as Draft;
  // Never add the optional key to old terms. Their exact JSON is signed.
  const hasStory=Object.hasOwn(d,"story");
  if(hasStory&&!validStory(d.story))return false;
  const hasOccasion=Object.hasOwn(d,"occasion");
  const tagged=Object.hasOwn(d,"cuisine");
  const located=Object.hasOwn(d,"restaurantPin");
  if(located&&d.restaurantPin!==null&&!validPin(d.restaurantPin))return false;
  const chosen=Object.hasOwn(d,"format");
  if(tagged&&d.cuisine!==""&&d.cuisine!=="Indian")return false;
  if(chosen&&d.format!=="pickup"&&d.format!=="dine_in")return false;
  if(Object.keys(d).length!==Object.keys(empty).length+Number(hasStory)+Number(hasOccasion)+Number(tagged)+Number(chosen)+Number(located))return false;
  if(hasOccasion&&typeof d.occasion!=="string")return false;
  for(const key of Object.keys(empty) as (keyof Draft)[]){
    if(!Object.hasOwn(d,key))return false;
    if(key==="contains")continue;
    const v=d[key];
    if(typeof v!=="string"||v.length>(key==="contents"?500:180)||v.includes("\0"))return false;
  }
  return !occasionError(d)&&Array.isArray(d.contains)&&new Set(d.contains).size===d.contains.length&&
    d.contains.every(a=>allergens.includes(a))&&(!d.contains.includes("None declared")||d.contains.length===1)&&
    ["added","included"].includes(d.mode)&&["none","drop","order"].includes(d.feeMode)&&
    [d.newPay,d.returningPay].every(m=>["none","fixed","percent"].includes(m))&&
    [d.refundStripe,d.remitter].every(m=>["helloDrop","restaurant"].includes(m))&&
    [d.poster,d.video].every(v=>!v||/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v))&&
    (!d.video||!!d.poster)&&["1","2","3","4"].includes(d.limit);
}
export function issues(d:Draft,now:number) {
  const opens=localTime(d.opens), close=closeTime(d);
  const eatIn=d.format==="dine_in",what=eatIn?"dine-in":"pickup",What=eatIn?"Dine-in":"Pickup";
  const name=d.name.trim(), cutoff=latestCutoff(d), end=instant(d.date,d.end);
  return [
    !d.restaurant.trim() ? "Enter a restaurant." :
    !name || name.length>28 || name.split(/\s+/).length>4 || /[$!]/.test(name) || name.toUpperCase()===name ?
      "Use a short Drop name in mixed case, up to four words, without a price or exclamation mark." :
    occasionError(d) || (!d.contents.trim() ? "List the items and portions." :
    !whole(d.feeds,1,999) ? "Enter a whole number of people served." :
    !d.poster ? "Choose a photo or video." :
    !d.contains.length ? "Choose allergens or explicitly select None declared." : ""),
    !whole(d.price,5,maxPriceDollars) ? "Use a whole-dollar price from $5 to $"+maxPriceDollars+"." :
    !whole(d.stock,5,maxStockUnits) ? "Enter 5 to "+maxStockUnits+" units." :
    !d.unit.trim() || !d.plural.trim() ? "Enter both unit labels." :
    !whole(d.limit,1,4) ? "Choose a limit of 1 to 4 per phone." : "",
    !d.date ? "Choose a "+what+" date." :
    !d.start||!d.end ? "Choose when "+what+" starts and ends." :
    !d.prep.trim() ? "Enter the prep time in minutes. For example, 120." :
    cutoff===null || end===null ? "Use valid Central times and 0–1,440 minutes of prep. Avoid repeated or missing hours." :
    end<=instant(d.date,d.start)! ? What+" must end after it starts." :
    !d.address.trim()||!d.city.trim() ? eatIn?"Enter the restaurant address and city.":"Enter a pickup address and city." :
    close===null||close>cutoff ? "Set the cutoff no later than the latest allowed time." :
    opens===null||opens>=close ? "Choose a claims open time before the cutoff." :
    close<=now ? "Choose a later "+what+" time so there is time to claim and prepare." :
    !/^(?:\+?1[ .-]?)?(?:\(\d{3}\)|\d{3})[ .-]?\d{3}[ .-]?\d{4}$/.test(d.phone.trim()) ? "Enter a US "+(eatIn?"restaurant":"pickup")+" phone number." : "",
    moneyError(d)
  ];
}

// One predicate for both the authenticated save and the pinned reader.
// A draft may be saved while incomplete, but it receives no activation check.
export function readyOffer(input:unknown):input is Draft {
  return isDraft(input)&&!issues(input,0).some(Boolean);
}
