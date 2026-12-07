/** Issue #117 - the approved restaurant/menu info the LLM draft may use (staged data until the Scout/record feed is wired). */
import type { ApprovedInfo } from "./llm-draft";

export const APPROVED_INFO: ApprovedInfo = {
  restaurant: "Spice House",
  menu: [
    { dish: "Haleem", priceCents: 1200, videoUrl: "/approved/haleem.mp4" },
    { dish: "Mandi", priceCents: 2400 },
    { dish: "Naan" }, // on the menu, no approved price
  ],
};
