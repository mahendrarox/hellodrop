import { browseSlides, FIXTURE_NOW } from "../feed/fixtures";
import { runState, type DropRun } from "../feed/model";
import { dropPath } from "../feed/navigation";
import { findCity } from "../feed/locations";

// One simulated release clock per browser, shared across dish switches,
// bfcache restores, reloads and the checkout page. Never used for live orders.
const clockKey = "hd-food-clock-v1";
export function testNow() {
  const now = Date.now();
  const raw = localStorage.getItem(clockKey);
  if (raw === null) localStorage.setItem(clockKey, String(now));
  const origin = Number(raw ?? now);
  if (!Number.isSafeInteger(origin) || origin <= 0 || origin > now) throw Error("Invalid sample clock");
  return FIXTURE_NOW + (now - origin);
}
export function available(run: DropRun, now: number) {
  return (
    !!run.approved_by &&
    !!run.approved_at &&
    runState(run, now) === "live" &&
    run.quantity > run.held_units + run.paid_units
  );
}
export function timerText(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const two = (n: number) => String(n).padStart(2, "0");
  return (
    (s >= 86400 ? Math.floor(s / 86400) + "d " : "") +
    [Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60, s % 60].map(two).join(":")
  );
}
export const referral = "?via=marco";
export const receiptKey = (id: string) => "hd-food-v1-" + id;

// Enrol only open, approved fixture offers in this rehearsal. No prices,
// attribution rates, arbitrary creators or SQL values come from query strings.
export function offerFor(id: unknown) {
  if (typeof id !== "string") return;
  for (const slide of browseSlides(FIXTURE_NOW)) {
    const entry = slide.drops.find((d) => d.drop.id === id);
    if (!entry || !available(entry.run, FIXTURE_NOW)) continue;
    const city = findCity(slide.area.slug);
    if (!city) continue;
    const run = entry.run;
    return {
      id,
      run,
      slug: entry.drop.slug,
      restaurant: slide.restaurant.name,
      restaurantSlug: slide.restaurant.slug,
      area: city.name,
      areaSlug: city.slug,
      metro: city.metro.toUpperCase(),
      cuisine: slide.cuisine.slug,
      stock: run.quantity - run.paid_units - run.held_units,
      back: dropPath(slide, entry) + referral,
    };
  }
}
export type FoodOffer = NonNullable<ReturnType<typeof offerFor>>;
