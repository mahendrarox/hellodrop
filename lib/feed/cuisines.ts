import {MAX_RESTAURANTS_PER_AREA, type Cuisine, type RestaurantSlide} from "./model";

export type CuisineGroup = {cuisine: Cuisine; restaurants: RestaurantSlide[]};

// Group the ranked, eligible restaurants, never the individual Drops.
export function cuisineGroups(slides: readonly RestaurantSlide[]) {
  const groups = new Map<string,CuisineGroup>();
  for (const slide of slides) {
    const {cuisine} = slide;
    if (!groups.has(cuisine.id)) groups.set(cuisine.id, {cuisine, restaurants: []});
    groups.get(cuisine.id)!.restaurants.push(slide);
  }
  return [...groups.values()];
}

// Prefer a mix in All. Fill unused slots from the original ranking. Never
// lose the selected restaurant on a deep link or when clearing a filter.
export function mainRestaurants(slides: readonly RestaurantSlide[], keep?: string) {
  const limit = MAX_RESTAURANTS_PER_AREA;
  if (slides.length <= limit) return slides;
  const counts = new Map<string,number>();
  const chosen = new Set<RestaurantSlide>();
  const pinned = slides.find(s => s.restaurant.id === keep);
  function add(s:RestaurantSlide) {
    chosen.add(s);
    counts.set(s.cuisine.id,(counts.get(s.cuisine.id) ?? 0)+1);
  }
  if (pinned) add(pinned);
  for (const s of slides) {
    if (chosen.size >= limit) break;
    if (!chosen.has(s) && (counts.get(s.cuisine.id) ?? 0)<2) add(s);
  }
  for (const s of slides) {
    if (chosen.size >= limit) break;
    chosen.add(s);
  }
  return slides.filter(s=>chosen.has(s));
}

/** The chooser keeps the familiar active-cuisine scope, with an explicit
 * switch to every eligible restaurant in the current market/radius.
 * When that cuisine has just one restaurant, use the full market instead. */
export type RestaurantScope = {label:string;restaurants:readonly RestaurantSlide[];kind:"cuisine"|"all"};
export function restaurantScopes(slides:readonly RestaurantSlide[],active?:CuisineGroup):RestaurantScope[] {
  if(slides.length<2)return [];
  const all:RestaurantScope={label:"All restaurants",restaurants:slides,kind:"all"};
  if(!active||active.restaurants.length<2)return [all];
  const cuisine:RestaurantScope={label:active.cuisine.label+" restaurants",restaurants:active.restaurants,kind:"cuisine"};
  return active.restaurants.length===slides.length?[cuisine]:[cuisine,all];
}
