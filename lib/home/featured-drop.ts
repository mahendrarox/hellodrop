/** UC-374: the one featured Drop (Drop #1) and its truthful claim state. Render-only; no storage, no inventory. */
export const PAYMENT_URL_ENV = "NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL";

export type FeaturedDrop = {
  eyebrow: string; restaurant: string; dish: string; serves: string; when: string; where: string;
  price: string; cap: string; prepaid: string; noShow: string;
};

export const DROP_1: FeaturedDrop = {
  eyebrow: "Drop #1",
  restaurant: "Fuzzy's Taco Shop",
  dish: "Regular Taco Family Meal",
  serves: "Serves 4–6",
  when: "Thu Dec 17 · 5–8 PM pickup",
  where: "13881 Midway Rd Ste 105, Farmers Branch",
  price: "$25",
  cap: "Only 25 available",
  prepaid: "Prepaid — give your name and phone number at the counter.",
  noShow: "No-shows are not refunded — your meal is made for you.",
};

/** Thu Dec 17, 2026 8:00 PM America/Chicago (CST, UTC-6) = Dec 18 02:00 UTC. */
export const DROP_1_ENDS_AT = Date.UTC(2026, 11, 18, 2, 0, 0);

export const CLAIM_LIVE_LABEL = "Claim this Drop — $25";
export const CLAIM_SOON_LABEL = "Opening soon";
export const ENDED_LABEL = "This Drop has ended";

export type ClaimState = { kind: "soon" } | { kind: "live"; url: string } | { kind: "ended" };

/** Only a well-formed https URL enables the live state; returns the value exactly as configured. */
export function validPaymentUrl(raw: string | undefined): string | null {
  if (!raw || raw !== raw.trim()) return null;
  try {
    return new URL(raw).protocol === "https:" ? raw : null;
  } catch {
    return null;
  }
}

export function claimState(now: Date, rawUrl: string | undefined): ClaimState {
  if (now.getTime() >= DROP_1_ENDS_AT) return { kind: "ended" };
  const url = validPaymentUrl(rawUrl);
  return url ? { kind: "live", url } : { kind: "soon" };
}
