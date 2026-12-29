import type { DropRun } from "./model";

// Staging samples only. Each clip, fallback, share image and summary is keyed
// to a Drop so a restaurant's other dish never supplies its media.
const food: Record<string, { summary: string; details?: Pick<DropRun, "description" | "includes" | "allergens"> }> = {
  taco: { summary: "12 tacos + sides · Serves 4–6" },
  thali: { summary: "2 curries, dal + naan · Serves 2" },
  biryani: {
    summary: "Chicken biryani + raita · Serves 4",
    details: {
      description: "Chicken layered with fragrant basmati rice, mint and fried onions. Serves four.",
      includes: ["Family tray of chicken biryani", "Cucumber raita"],
      allergens: ["milk"],
    },
  },
  "goat-biryani": {
    summary: "Goat dum biryani + salan · Serves 3",
    details: {
      description: "Slow-cooked goat and basmati rice with mint, fried onions and mirchi ka salan.",
      includes: ["Goat dum biryani", "Mirchi ka salan", "Raita"],
      allergens: ["milk","peanut","sesame"],
    },
  },
  "paneer-pulav": {
    summary: "Paneer, peas + raita · Serves 2",
    details: {
      description: "Golden paneer cubes and peas folded into fragrant basmati rice.",
      includes: ["Paneer pulav", "Mint raita"],
      allergens: ["milk"],
    },
  },
  "egg-biryani": {
    summary: "Spiced eggs + basmati rice · Serves 2",
    details: {
      description: "Spiced eggs with saffron rice, caramelized onions and fresh herbs.",
      includes: ["Egg biryani", "Onion raita"],
      allergens: ["egg","milk"],
    },
  },
  pizza: {
    summary: "2 pepperoni pizzas + garlic knots · Serves 4",
    details: {
      description: "Two pepperoni pizzas with mozzarella and basil, plus warm garlic knots.",
      includes: ["2 pepperoni pizzas", "6 garlic knots"],
      allergens: ["milk", "wheat"],
    },
  },
  "dim-sum": {
    summary: "Dumplings + siu mai · Serves 2",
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
  if(run.drop_id.startsWith("drop-")&&run.id.startsWith("studio-"))return run.description;
  if(run.drop_id==="biryani-test-tray")return run.description+" · Tax included";
  if(run.studioPreview)return run.studioPreview.summary;
  return run.poster_url.startsWith("/feed-preview/") ? food[run.poster_url.slice("/feed-preview/".length,-".webp".length)]?.summary : undefined;
}
