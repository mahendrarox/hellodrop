import type {MarketCard} from "./market-packs";
import type {SlideDrop} from "./model";

const clean=(s:string)=>s.trim().toLowerCase().replace(/\s+/g," ");
export const segment=(s:string)=>clean(s).normalize("NFKD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
export const dish=(d:SlideDrop)=>segment(d.run.short_name||d.run.name);
export function rank(d:SlideDrop){
  const state=(d.run as typeof d.run & {initialAvailability?:string}).initialAvailability;
  return d.run.cancelled_at||["sold_out","stopped","closed"].includes(state??"")?Infinity:Date.parse(d.run.closes_at)||Infinity;
}
export function directory(cards:MarketCard[]){
  const groups=new Map<string,MarketCard>();
  for(const card of cards){
    const address=clean(card.restaurant.address??"");
    const key=JSON.stringify([card.area.slug,clean(card.restaurant.name),address||card.restaurant.id||card.drops[0].drop.restaurant_id]);
    const prior=groups.get(key);
    const drops=[...(prior?.drops??[]),...card.drops];
    const first=drops.reduce((a,b)=>rank(b)<rank(a)?b:a);
    groups.set(key,{...card,groupKey:key,drops,selectedRun:first.run.id});
  }
  const deadline=(card:MarketCard)=>Math.min(...card.drops.map(rank));
  return [...groups.values()].sort((a,b)=>deadline(a)-deadline(b));
}
export function resolveRestaurant(cards:MarketCard[],area:string,restaurant:string,drop?:string){
  const matches=directory(cards).filter(c=>c.area.slug===area&&segment(c.restaurant.name)===restaurant);
  if(matches.length!==1||!restaurant)return;
  const card=matches[0];
  if(drop===undefined)return card;
  const entries=card.drops.filter(d=>dish(d)===drop);
  if(!drop||entries.length!==1)return;
  return {...card,selectedRun:entries[0].run.id};
}
