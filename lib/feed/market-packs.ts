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
export function packGroup(card:RestaurantSlide){
  return JSON.stringify([card.restaurant.name,card.restaurant.address,card.area.slug,date(card)]);
}
export const marketCardKey=(card:MarketCard)=>card.groupKey??card.drops[0].run.id;
const order=(a:SlideDrop,b:SlideDrop)=>a.run.price_cents-b.run.price_cents||a.run.id.localeCompare(b.run.id);
const saleWindow=(entry:SlideDrop,now:number)=>Date.parse(entry.run.closes_at)>now&&
  availability(entry)!=="stopped"&&!entry.run.cancelled_at;
const discoverable=(entry:SlideDrop,now:number)=>saleWindow(entry,now)&&availability(entry)!=="sold_out";
const selectable=(entry:SlideDrop,now:number)=>discoverable(entry,now)&&Date.parse(entry.run.opens_at)<=now&&availability(entry)!=="closed"&&availability(entry)!=="held";
export function groupMarketPacks(cards:RestaurantSlide[],now:number,target?:string):MarketCard[]{
  const groups=new Map<string,MarketCard>();
  for(const card of cards){
    const key=packGroup(card),old=groups.get(key);
    groups.set(key,{...card,groupKey:key,drops:[...(old?.drops??[]),...card.drops]});
  }
  return [...groups.values()].flatMap(card=>{
    const drops=[...card.drops].sort(order);
    const requested=target===undefined?undefined:drops.find(d=>d.drop.slug===target);
    if(target!==undefined&&!requested)return [];
    const first=requested??drops.find(d=>selectable(d,now))??drops.find(d=>discoverable(d,now))??drops[0];
    // A closed or sold-out sibling remains selectable alongside its group.
    // Single closed cards retain the previous market exclusion; direct links
    // remain available separately for their original receipt.
    if(!requested&&!drops.some(d=>discoverable(d,now))&&
      !(drops.length>1&&drops.some(d=>saleWindow(d,now))))return [];
    return [{...card,drops,selectedRun:first.run.id}];
  });
}
export const packLabel=(entry:SlideDrop)=>entry.run.short_name?.trim()||entry.run.name;
export function packHref(area:string,slug:string,source?:string){
  const query=source&&/^[a-f0-9]{64}$/.test(source)?"?hdsrc="+source:"";
  return "/"+area+"/studio/"+slug+query;
}
