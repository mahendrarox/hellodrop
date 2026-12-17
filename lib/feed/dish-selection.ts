import type { FeedSnapshot, RestaurantSlide, SlideDrop } from "./model";

// D-6. The catalog supplies display data. Never parse a title or guess servings.
export type DishInfo = {
  group: string;
  variant: string;
  contents: string;
  servings: string;
  minimumServings: number;
};
export type Choice = DishInfo & { slide: RestaurantSlide; entry: SlideDrop };
export type SortOrder = "rank" | "price" | "pickup" | "servings";
export type Selection = {
  area: string | null;
  group: string;
  id: string;
  remembered: Readonly<Record<string,string>>;
};

export function choicesFrom(snapshot: FeedSnapshot, catalog: ReadonlyMap<string, DishInfo>) {
  return snapshot.slides.flatMap(slide => slide.drops.map(entry => {
    const info = catalog.get(entry.drop.dish_key);
    if (!info) throw new Error("Missing dish catalog entry for " + entry.drop.id);
    return { ...info, entry, slide };
  }));
}

export const countRestaurants = (rows: readonly Choice[]) =>
  new Set(rows.map(r => r.slide.restaurant.id)).size;

export function inArea(rows: readonly Choice[], area: string | null) {
  return rows.filter(r => area === null || r.slide.area.slug === area);
}

export function ordered(rows: readonly Choice[], order: SortOrder) {
  const sorted = [...rows];
  if (order === "price") sorted.sort((a,b) => a.entry.run.price_cents - b.entry.run.price_cents);
  if (order === "servings") sorted.sort((a,b) => b.minimumServings - a.minimumServings);
  if (order === "pickup") sorted.sort((a,b) =>
    Date.parse(a.entry.run.use_starts_at) - Date.parse(b.entry.run.use_starts_at));
  return sorted;
}

// Resolve against the eligible rows every time. Never carry stale price or media.
export function selectDrop(rows: readonly Choice[], previous?: Selection, change: {
  area?: string | null; group?: string; id?: string;
} = {}): Selection {
  const area = change.area === undefined ? previous?.area ?? null : change.area;
  const local = inArea(rows, area);
  const target = local.find(r => r.entry.drop.id === change.id);
  const requested = target?.group ?? change.group ?? previous?.group;
  const group = local.find(r => r.group === requested)?.group ?? local[0]?.group ?? "";
  const options = local.filter(r => r.group === group);
  const key = JSON.stringify([area, group]);
  const remembered = previous?.remembered ?? {};
  const active = target ?? options.find(r => r.entry.drop.id === previous?.id)
    ?? options.find(r => r.entry.drop.id === remembered[key]) ?? options[0];
  const id = active?.entry.drop.id ?? "";
  return {area, group, id, remembered: id ? {...remembered,[key]:id} : remembered};
}

export function selectedChoices(rows: readonly Choice[], state: Selection, order: SortOrder) {
  const local = inArea(rows,state.area);
  const tabs = [...new Set(local.map(r => r.group))];
  const options = ordered(local.filter(r => r.group === state.group), order);
  const active = options.find(r => r.entry.drop.id === state.id);
  const grouped = options.length > 10;
  const visible = grouped ? options.filter(r => r.variant === active?.variant) : options;
  const variants = [...new Set(options.map(r => r.variant))];
  const strip = visible.map(row => {
    const repeated = visible.filter(other => other.variant === row.variant);
    const name = row.slide.restaurant.name;
    const variant = repeated.length === 1 ? row.variant :
      repeated.filter(r => r.slide.restaurant.name === name).length === 1 ? name :
      name + " · " + row.entry.run.name;
    return {row,label:variant};
  });
  return {active,tabs,options,strip,grouped,variants,count:countRestaurants(visible)};
}

// D-47. A sideways swipe changes restaurants, even with two Drops at one place.
export function adjacent(rows: readonly Choice[], current: Choice, direction: -1 | 1) {
  const i = rows.indexOf(current);
  if (i < 0) return current;
  for (let next = i + direction; next >= 0 && next < rows.length; next += direction) {
    if (rows[next].slide.restaurant.id !== current.slide.restaurant.id) return rows[next];
  }
  return current;
}
