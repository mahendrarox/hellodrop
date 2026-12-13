/**
 * Issue #163 - the published Drops the claim page serves, and the approved claim settings. These ship in the code:
 * the claim page never reads Drop terms (price, cap, published state, cutoff) from customer browser storage.
 * Drop #1 terms are locked: Fuzzy's Taco Shop, Thu Dec 17, 2026, $25, cap 25, pickup 5:00-8:00 PM.
 */
import { PICKUP_TIMEZONE, type Drop } from "../drops/drop";
import type { ClaimTerms } from "./core";

/** The five approved claim settings for Drop #1: per-phone cap 2, 10-minute hold, claims close 4:00 PM Dec 17 (on the Drop), phone verified by text code. */
export const APPROVED_TERMS: ClaimTerms = { perCustomerCap: 2, holdMinutes: 10, city: "Farmers Branch", zips: ["75234", "75244"] };

/** Written out in full (not built by the create form), so loading the page can never throw on a past date. */
export const DROP_1: Drop = {
  id: "drop-1", restaurant: "Fuzzy's Taco Shop", dishName: "Regular Taco Family Meal", description: "Tacos", portion: "Family meal",
  dropType: "bundle", serves: "4", fulfillment_mode: "pickup", mediaUrl: "", mediaKind: "", priceCents: 2500, regularPriceCents: 4000, maxQty: 25,
  status: "draft", published: true, restaurantConfirmed: false, confirmationVoided: false, rev: 0, timezone: PICKUP_TIMEZONE,
  pickupDate: "2026-12-17", pickupStart: "17:00", pickupEnd: "20:00", cutoffDate: "2026-12-17", cutoffTime: "16:00",
};

export const CATALOG: ReadonlyArray<{ drop: Drop; terms: ClaimTerms }> = [{ drop: DROP_1, terms: APPROVED_TERMS }];
export const findPublished = (id: string | null) => CATALOG.find((c) => c.drop.id === id) ?? null;
