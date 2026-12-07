/** Issue #123: the restaurant's approved menu info the drafting seam works from (staging sample, data not instructions). */
import type { ApprovedInfo } from "./llm-draft";

export const APPROVED_INFO: ApprovedInfo = {
  restaurant: "Spice House",
  menu: [
    { dish: "Haleem", priceCents: 1200, about: "Slow-cooked Haleem.", videoUrl: "approved-video:haleem" },
    { dish: "Mandi", priceCents: 2400, about: "Mandi rice with meat." },
    { dish: "Naan", about: "Naan bread." },
  ],
};
