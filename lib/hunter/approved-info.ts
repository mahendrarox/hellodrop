/** Issue #127: the restaurant's approved menu info the drafting seam works from (staging sample, data not instructions). */
import type { ApprovedInfo } from "./llm-draft";

export const APPROVED_INFO: ApprovedInfo = {
  restaurant: "Spice House",
  menu: [
    { dish: "Haleem", priceCents: 1200, about: "Slow-cooked Haleem.", videoUrl: "approved-video:haleem" },
    { dish: "Mandi", priceCents: 2400, about: "Mandi rice with meat." },
    { dish: "Naan", about: "Naan bread." },
    // an approved sentence that spells out a price: it is refused as copy, so the stored copy falls back to the price-free template
    { dish: "Karahi", priceCents: 1200, about: "Karahi costs twelve dollars." },
  ],
};
