/** v9 §4: read model, not an invented persistence schema. Timestamps are UTC
 * ISO strings and prices are cents. No provider credentials or customer PII. */
type RecordFields = { id: string; created_at: string; updated_at: string };
export type Area = RecordFields & { slug: string; name: string; time_zone: string; is_default: boolean };
export type Cuisine = RecordFields & { slug: string; label: string };
export type Restaurant = RecordFields & {
  area_id: string; cuisine_id: string; slug: string; name: string; address: string;
  lat: number | null; lng: number | null; status: "draft" | "active" | "paused";
  contact_phone: string | null; payout_account_ref: string | null; terms_accepted_at: string | null;
};
export type Drop = RecordFields & {
  restaurant_id: string; slug: string; dish_key: string; status: "draft" | "active" | "retired"; redirect_drop_id: string | null;
};
export type Allergen = "milk" | "egg" | "wheat" | "soy" | "peanut" | "tree nut" | "fish" | "shellfish" | "sesame" | "None declared";
export type DropRun = RecordFields & {
  story?:string; packFeeds?:number; taxAdded?:boolean;
  occasion?: string;
  openingWindow?: {asOf:number;opensAt:number};
  studioPreview?: {summary:string; price:string; cutoff:string};
  drop_id: string; run_number: number; name: string; short_name: string | null;
  description: string; includes: readonly string[]; allergens: readonly Allergen[];
  price_cents: number; quantity: number; paid_units: number; held_units: number;
  max_units_per_phone: 1 | 2 | 3 | 4; format: "pickup" | "dine_in";
  opens_at: string; closes_at: string; use_starts_at: string; use_ends_at: string;
  use_window_text: string; prep_lead_minutes: number; video_url: string | null; poster_url: string;
  cancelled_at: string | null; first_sold_out_at: string | null; final_count_sent_at: string | null;
  approved_at: string | null; approved_by: string | null;
};
export type FeedTables = {
  areas: readonly Area[]; cuisines: readonly Cuisine[]; restaurants: readonly Restaurant[];
  drops: readonly Drop[]; drop_runs: readonly DropRun[];
};
export type RunState = "cancelled" | "scheduled" | "live" | "sold_out" | "closed";
export type SlideDrop = { drop: Drop; run: DropRun };
export type RestaurantSlide = {
  restaurant: Restaurant; area: Area; cuisine: Cuisine;
  drops: readonly SlideDrop[];
};
export type FeedSnapshot = { now: number; slides: readonly RestaurantSlide[] };
export interface FeedReadSource {
  read(now: number): FeedSnapshot;
}
export function runState(run: DropRun, now: number): RunState {
  if (run.cancelled_at) return "cancelled";
  if (now < Date.parse(run.opens_at)) return "scheduled";
  if (run.paid_units === run.quantity) return "sold_out";
  return now < Date.parse(run.closes_at) ? "live" : "closed";
}
/** R-7/R-20/D-21: a cancelled or unapproved run is never the displayed run. */
export function currentRun(runs: readonly DropRun[], now: number): DropRun | undefined {
  const approved = runs.filter(r => r.approved_at && r.approved_by && !r.cancelled_at);
  return approved.filter(r => runState(r, now) === "live").sort((a,b)=>Date.parse(a.closes_at)-Date.parse(b.closes_at))[0]
    ?? approved.filter(r => runState(r, now) === "scheduled").sort((a,b) => Date.parse(a.opens_at)-Date.parse(b.opens_at))[0]
    ?? [...approved].sort((a,b) => b.run_number-a.run_number)[0];
}
/** D-25–29: state/time ordering, daily deterministic tie breaker, bounded
 * area feeds. A directly linked drop stays reachable even outside the cap. */
export const MAX_RESTAURANTS_PER_AREA=7;
const DAY=86400000;
function sortKey(run:DropRun,now:number):[number,number] {
  const state=runState(run,now);
  if(state==="live")return [0,Date.parse(run.closes_at)];
  if(state==="scheduled")return [1,Date.parse(run.opens_at)];
  return [2,-Date.parse(state==="sold_out"?(run.first_sold_out_at??run.closes_at):run.closes_at)];
}
function compareRun(a:DropRun,b:DropRun,now:number){
  const x=sortKey(a,now),y=sortKey(b,now);return x[0]-y[0]||x[1]-y[1];
}
function recent(run:DropRun,now:number){
  const state=runState(run,now);
  return state==="live"||state==="scheduled"||
    (state!=="cancelled"&&now+sortKey(run,now)[1]<=14*DAY);
}
function hash(seed:string){let h=2166136261;for(const c of seed)h=Math.imul(h^c.charCodeAt(0),16777619);return h>>>0;}
export function bestDrop(slide:RestaurantSlide,now:number):SlideDrop{
  return [...slide.drops].sort((a,b)=>compareRun(a.run,b.run,now)||a.drop.id.localeCompare(b.drop.id))[0];
}
type FeedOptions={areaId?:string;targetDropId?:string;limit?:number;visitIds?:readonly string[]};
export function readFeed(tables:FeedTables, now: number,options:FeedOptions={}):FeedSnapshot {
  const target=options.targetDropId;
  const slides = tables.restaurants.flatMap(restaurant => {
    if (options.visitIds&&!options.visitIds.includes(restaurant.id) || restaurant.status !== "active" || options.areaId&&restaurant.area_id!==options.areaId) return [];
    const area = tables.areas.find(a => a.id === restaurant.area_id);
    const cuisine = tables.cuisines.find(c => c.id === restaurant.cuisine_id);
    if (!area || !cuisine) return [];
    const candidates = tables.drops.filter(d => d.restaurant_id === restaurant.id && d.status === "active").flatMap(drop => {
      const run = currentRun(tables.drop_runs.filter(r => r.drop_id === drop.id), now);
      return run&&(recent(run,now)||drop.id===target) ? [{drop,run}] : [];
    });
    // Rank eligibility but keep the stable short-name pill order in the table.
    const chosen=[...candidates].sort((a,b)=>Number(b.drop.id===target)-Number(a.drop.id===target)||compareRun(a.run,b.run,now)).slice(0,2);
    const drops=candidates.filter(d=>chosen.includes(d));
    return drops.length ? [{restaurant,area,cuisine,drops}] : [];
  });
  const ranked=slides.sort((a,b)=>{
    const order=compareRun(bestDrop(a,now).run,bestDrop(b,now).run,now);
    const day=Math.floor(now/DAY);
    return order||hash(day+":"+a.restaurant.id)-hash(day+":"+b.restaurant.id)||a.restaurant.id.localeCompare(b.restaurant.id);
  });
  const counts=new Map<string,number>();
  const limited=ranked.filter(s=>{
    const n=counts.get(s.area.id)??0;
    if(!options.visitIds&&n>=(options.limit??MAX_RESTAURANTS_PER_AREA))return false;
    counts.set(s.area.id,n+1);return true;
  });
  const linked=ranked.find(s=>s.drops.some(d=>d.drop.id===target));
  if(linked)return {now,slides:[linked,...limited.filter(s=>s.restaurant.id!==linked.restaurant.id)]};
  return {now,slides:limited};
}
/** D-29: refresh facts/state, never reshuffle the visit. Removed restaurants
 * leave the feed; new restaurants are discovered on the next visit. */
export function keepVisitOrder(previous:FeedSnapshot,fresh:FeedSnapshot):FeedSnapshot{
  const slides=previous.slides.flatMap(old=>{
    const next=fresh.slides.find(s=>s.restaurant.id===old.restaurant.id);
    if(!next)return [];
    const drops=old.drops.flatMap(d=>next.drops.find(n=>n.drop.id===d.drop.id)??[]);
    const newly=next.drops.filter(d=>!drops.some(old=>old.drop.id===d.drop.id));
    return [{...next,drops:[...drops,...newly]}];
  });
  return {now:fresh.now,slides};
}
