import type {RestaurantSlide,SlideDrop} from "./model";

export type MarketCard=RestaurantSlide & {groupKey?:string;selectedRun?:string};
type Availability=SlideDrop["run"] & {initialAvailability?:string};
const availability=(entry:SlideDrop)=>(entry.run as Availability).initialAvailability;
function date(card:RestaurantSlide){
  const run=card.drops[0].run;
  return new Intl.DateTimeFormat("en-CA",{timeZone:card.area.time_zone,year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(run.use_starts_at));
}
// Studio IDs identify individual drafts, not a merchant. Match the same
// exact approved counter and local service date; never join branches by name alone.
const normalized=(value:string)=>value.trim().replace(/\s+/g," ").toLowerCase();
export function packGroup(card:RestaurantSlide){
  return JSON.stringify([normalized(card.restaurant.name),normalized(card.restaurant.address),card.area.slug,date(card)]);
}
export const marketCardKey=(card:MarketCard)=>card.groupKey??card.drops[0].run.id;
const order=(a:SlideDrop,b:SlideDrop)=>a.run.price_cents-b.run.price_cents||a.run.id.localeCompare(b.run.id);
const saleWindow=(entry:SlideDrop,now:number)=>Date.parse(entry.run.closes_at)>now&&
  availability(entry)!=="stopped"&&!entry.run.cancelled_at;
const started=(entry:SlideDrop,now:number)=>Date.parse(entry.run.opens_at)<=now;
const discoverable=(entry:SlideDrop,now:number)=>started(entry,now)&&saleWindow(entry,now)&&availability(entry)!=="sold_out";
const selectable=(entry:SlideDrop,now:number)=>discoverable(entry,now)&&Date.parse(entry.run.opens_at)<=now&&availability(entry)!=="closed"&&availability(entry)!=="held";
const upcoming=(entry:SlideDrop,now:number)=>!started(entry,now)&&Number.isFinite(Date.parse(entry.run.opens_at))&&saleWindow(entry,now)&&availability(entry)!=="sold_out";
// Keep scheduled discovery opt-in until the Coming soon face and server-clock
// transition are ready together. Existing published catalog callers stay unchanged.
export function groupMarketPacks(cards:RestaurantSlide[],now:number,target?:string,includeScheduled=false):MarketCard[]{
  const groups=new Map<string,MarketCard>();
  for(const card of cards){
    const key=packGroup(card),old=groups.get(key);
    groups.set(key,{...card,groupKey:key,drops:[...(old?.drops??[]),...card.drops]});
  }
  const grouped=[...groups.values()].flatMap(card=>{
    const drops=[...card.drops].sort(order);
    const requested=target===undefined?undefined:drops.find(d=>d.drop.slug===target);
    if(target!==undefined&&!requested)return [];
    const next=includeScheduled?drops.filter(d=>upcoming(d,now)).sort((a,b)=>Date.parse(a.run.opens_at)-Date.parse(b.run.opens_at)||order(a,b))[0]:undefined;
    const first=requested??drops.find(d=>selectable(d,now))??drops.find(d=>discoverable(d,now))??next??drops[0];
    // A closed or sold-out sibling remains selectable alongside its group.
    // Single closed cards retain the previous market exclusion; direct links
    // remain available separately for their original receipt.
    if(!requested&&!next&&!drops.some(d=>discoverable(d,now))&&
      !(drops.length>1&&drops.some(d=>started(d,now)&&saleWindow(d,now))))return [];
    return [{...card,drops,selectedRun:first.run.id}];
  });
  if(!includeScheduled||target!==undefined)return grouped;
  const nextTime=(card:MarketCard)=>{
    if(card.drops.some(d=>discoverable(d,now)))return -Infinity;
    return Math.min(...card.drops.filter(d=>upcoming(d,now)).map(d=>Date.parse(d.run.opens_at)));
  };
  // Stable order for open groups, then earliest eligible opening.
  return grouped.sort((a,b)=>{const x=nextTime(a),y=nextTime(b);return x===y?0:x<y?-1:1;});
}
export function packLabels(entries:readonly SlideDrop[],zone="America/Chicago"):string[]{
  const words=entries.map(e=>e.run.name.trim().split(/\s+/));
  if(words.length>1){
    while(words.every(w=>w.length&&w[0].toLowerCase()===words[0][0].toLowerCase()))words.forEach(w=>w.shift());
    while(words.every(w=>w.length&&w[w.length-1].toLowerCase()===words[0][words[0].length-1].toLowerCase()))words.forEach(w=>w.pop());
  }
  const names=entries.map((e,i)=>e.run.short_name?.trim()||words[i].join(" ")||e.run.name.trim());
  const on=(e:SlideDrop,options:Intl.DateTimeFormatOptions)=>new Intl.DateTimeFormat("en-US",{timeZone:zone,...options}).format(new Date(e.run.use_starts_at));
  const date=(e:SlideDrop)=>on(e,{year:"numeric",month:"numeric",day:"numeric"}),weekday=(e:SlideDrop)=>on(e,{weekday:"short"});
  // The same dish on several days needs the day, not the price.
  const candidates=names.map((s,i)=>{
    const twins=entries.filter((_,j)=>names[j].toLowerCase()===s.toLowerCase());
    if(!s||twins.length<2||s.length>12||new Set(twins.map(date)).size!==twins.length)return entries[i].run.short_name?.trim()||words[i].join(" ");
    return s+" · "+(new Set(twins.map(weekday)).size===twins.length?weekday(entries[i]):on(entries[i],{month:"short",day:"numeric"}));
  });
  const price=(e:SlideDrop)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:2,minimumFractionDigits:e.run.price_cents%100?2:0}).format(e.run.price_cents/100);
  const labels=candidates.map((s,i)=>!s||s.length>12&&!s.includes(" · ")||candidates.filter(x=>x.toLowerCase()===s.toLowerCase()).length>1?price(entries[i]):s);
  return labels.map((s,i)=>labels.filter(x=>x.toLowerCase()===s.toLowerCase()).length>1?s+" · "+(i+1):s);
}
export function packHref(area:string,slug:string,source?:string){
  const query=source&&/^[a-f0-9]{64}$/.test(source)?"?hdsrc="+source:"";
  return "/"+area+"/studio/"+slug+query;
}
