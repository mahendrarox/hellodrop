import type {MarketCard} from "./market-packs";
import type {SlideDrop} from "./model";
import {findCity,miles,type City} from "./locations";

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
// Ended pickup or dine-in windows leave the tabs. Exact-version links do not
// use this function, so paid customers keep theirs.
const ended=(d:SlideDrop,now:number)=>Date.parse(d.run.use_ends_at)<=now;
// L-10: a stable dish link opens the current run: open and closing soonest,
// then the next to open, then the latest one that ended.
function currentRun(drops:SlideDrop[],now:number){
  const opens=(d:SlideDrop)=>Date.parse(d.run.opens_at);
  const least=(list:SlideDrop[],by:(d:SlideDrop)=>number)=>list.reduce<SlideDrop|undefined>((a,b)=>a&&by(a)<=by(b)?a:b,undefined);
  return least(drops.filter(d=>Number.isFinite(rank(d))&&opens(d)<=now&&rank(d)>now),rank)??
    least(drops.filter(d=>opens(d)>now&&!d.run.cancelled_at),opens)??
    least(drops,d=>-Date.parse(d.run.use_ends_at));
}
export function resolveRestaurant(cards:MarketCard[],area:string,restaurant:string,drop?:string,now=Date.now()){
  const matches=directory(cards).filter(c=>c.area.slug===area&&segment(c.restaurant.name)===restaurant);
  if(matches.length!==1||!restaurant)return;
  const card=matches[0],active=card.drops.filter(d=>!ended(d,now));
  if(drop===undefined){
    const first=currentRun(active,now);
    return first?{...card,drops:active,selectedRun:first.run.id}:card;
  }
  const entries=card.drops.filter(d=>dish(d)===drop);
  // Different dishes that share a short name must never stand in for each other.
  if(!drop||new Set(entries.map(d=>segment(d.run.name))).size!==1)return;
  const selected=currentRun(entries,now)!;
  return {...card,drops:card.drops.filter(d=>d===selected||active.includes(d)),selectedRun:selected.run.id};
}
// Until Studio saves a restaurant's map location, use the center of its city.
// Without this a Frisco Drop would vanish from Prosper, a few miles away.
export function nearCity(card:MarketCard,city:City,range=10){
  if(card.area.slug===city.slug)return true;
  const {lat,lng}=card.restaurant;
  const point=typeof lat==="number"&&typeof lng==="number"?{lat,lng}:findCity(card.area.slug);
  return !!point&&miles(city,point)<=range;
}
