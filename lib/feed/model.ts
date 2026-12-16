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
  return approved.find(r => runState(r, now) === "live")
    ?? approved.filter(r => runState(r, now) === "scheduled").sort((a,b) => Date.parse(a.opens_at)-Date.parse(b.opens_at))[0]
    ?? [...approved].sort((a,b) => b.run_number-a.run_number)[0];
}
/** Feed order is the fixture order in P1a; ranking and gestures belong to later slices. */
export function readFeed(tables: FeedTables, now: number): FeedSnapshot {
  const slides = tables.restaurants.flatMap(restaurant => {
    if (restaurant.status !== "active") return [];
    const area = tables.areas.find(a => a.id === restaurant.area_id);
    const cuisine = tables.cuisines.find(c => c.id === restaurant.cuisine_id);
    if (!area || !cuisine) return [];
    const drops = tables.drops.filter(d => d.restaurant_id === restaurant.id && d.status === "active").flatMap(drop => {
      const run = currentRun(tables.drop_runs.filter(r => r.drop_id === drop.id), now);
      return run ? [{drop,run}] : [];
    });
    return drops.length ? [{restaurant,area,cuisine,drops}] : [];
  });
  return {now, slides};
}
