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
