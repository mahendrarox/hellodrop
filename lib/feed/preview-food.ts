import type { DropRun } from "./model";

// Staging samples only. Each clip, fallback, share image and summary is keyed
// to a Drop so a restaurant's other dish never supplies its media.
const food: Record<string, { summary: { dish: string; serves: string }; details?: Pick<DropRun, "description" | "includes" | "allergens"> }> = {
  taco: { summary: { dish: "12 tacos + sides", serves: "4–6" } },
  thali: { summary: { dish: "2 curries, dal + naan", serves: "2" } },
  biryani: {
    summary: { dish: "Chicken biryani + raita", serves: "4" },
    details: {
      description: "Chicken layered with fragrant basmati rice, mint and fried onions, with cool cucumber raita on the side.",
      includes: ["Family tray of chicken biryani", "Cucumber raita"],
      allergens: ["milk"],
    },
  },
  "goat-biryani": {
    summary: { dish: "Goat dum biryani + salan", serves: "3" },
    details: {
      description: "Slow-cooked goat and basmati rice with mint, fried onions and mirchi ka salan.",
      includes: ["Goat dum biryani", "Mirchi ka salan", "Raita"],
      allergens: ["milk","peanut","sesame"],
    },
  },
  "paneer-pulav": {
    summary: { dish: "Paneer, peas + raita", serves: "2" },
    details: {
      description: "Golden paneer cubes and peas folded into fragrant basmati rice.",
      includes: ["Paneer pulav", "Mint raita"],
      allergens: ["milk"],
    },
  },
  "egg-biryani": {
    summary: { dish: "Spiced eggs + basmati rice", serves: "2" },
    details: {
      description: "Spiced eggs with saffron rice, caramelized onions and fresh herbs.",
      includes: ["Egg biryani", "Onion raita"],
      allergens: ["egg","milk"],
    },
  },
  pizza: {
    summary: { dish: "2 pepperoni pizzas + garlic knots", serves: "4" },
    details: {
      description: "Two pepperoni pizzas with mozzarella and basil, plus warm garlic knots.",
      includes: ["2 pepperoni pizzas", "6 garlic knots"],
      allergens: ["milk", "wheat"],
    },
  },
  "dim-sum": {
    summary: { dish: "Dumplings + siu mai", serves: "2" },
    details: {
      description: "A steamer of shrimp dumplings and siu mai for two.",
      includes: ["6 shrimp dumplings", "6 siu mai", "Dipping sauce"],
      allergens: ["shellfish", "wheat", "soy"],
    },
  },
};

export function foodPreviewRun(run: DropRun): DropRun {
  const sample = food[run.drop_id];
  if (!sample) return run;
  const media = "/feed-preview/" + run.drop_id;
  return {
    ...run, ...sample.details,
    poster_url: media + ".webp",
    video_url: run.drop_id === "dim-sum" ? null : media + ".mp4",
  };
}

export function previewSummary(run: DropRun) {
  // A fallback or mismatched poster must never lend another dish its portion.
  if (run.poster_url !== "/feed-preview/" + run.drop_id + ".webp") return undefined;
  return food[run.drop_id]?.summary;
}
