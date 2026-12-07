/**
 * Issue #96 (H1a) - Hunter two-layer data architecture (UC-694-698, UC-634, UC-641).
 * One shared playbook per cuisine; one siloed record per restaurant. The silo is enforced by closure:
 * the only way to a record is readRecord(restaurantId), which returns a copy of that one record.
 * Nothing here publishes: drafts are unpublished Drop records until the two human gates pass (process, not code).
 */
import { createDrop, formatCents, type Drop, type DropInput, type Serves } from "../drops/drop";

/** `prominent`: the dish is featured on the menu (UC-646 Standard path signal, with public reviews). */
export type MenuItem = { dish: string; priceCents: number; prominent?: boolean };
export type Review = { text: string; dishes: string[]; sentiment: "praise" | "disappoint" };

/** Draft input is menu + public reviews only. There is deliberately no field for sales or invoice data. */
export type DraftInput = { restaurant: string; menu: MenuItem[]; reviews: Review[] };
export type HunterDraft = { source: "hunter" | "human"; drop: Drop; signals: string[] };
export type DraftResult = { draft: HunterDraft; dataRequests: string[] };

/**
 * UC-694 / UC-634 / UC-646 (Standard path): a bundle draft from menu + reviews alone; never asks for sales or invoice data.
 * "Proven" here is menu prominence + public review praise. A dish with neither is never chosen.
 */
export function draftBundle(input: DraftInput): DraftResult {
  const praised = new Map<string, number>();
  for (const r of input.reviews) if (r.sentiment === "praise") for (const d of r.dishes) praised.set(d, (praised.get(d) ?? 0) + 1);
  const rank = (m: MenuItem) => praised.get(m.dish) ?? 0;
  const proven = input.menu.filter((m) => m.prominent === true || rank(m) > 0);
  const picks = proven.sort((a, b) => rank(b) - rank(a)).slice(0, 2);
  if (picks.length < 2) throw new Error("A bundle needs at least two menu-prominent or review-praised dishes");
  const signals = picks.map((m) => `${m.dish}: ${m.prominent ? "menu-prominent, " : ""}praised in ${rank(m)} public review(s)`);
  return { draft: { source: "hunter", drop: bundleDrop(input.restaurant, picks, "2"), signals }, dataRequests: [] };
}

/** UC-644/647: a bundle priced at the sum of its singles (curation, not discount), serving 2 or more. */
function bundleDrop(restaurant: string, picks: MenuItem[], serves: Serves): Drop {
  const sum = picks.reduce((s, m) => s + m.priceCents, 0);
  return createDrop({
    restaurant,
    dishName: picks.map((m) => m.dish).join(" + "),
    description: `Bundle of ${picks.map((m) => `${m.dish} (${formatCents(m.priceCents)})`).join(" and ")}`,
    portion: picks.map((m) => m.dish).join(", "),
    dropType: "bundle", serves, mediaUrl: "", mediaKind: "",
    priceText: formatCents(sum), regularPriceText: formatCents(sum), maxQtyText: "10",
  });
}

/** One POS order: the dishes ordered together and how many people the order served. */
export type PosOrder = { dishes: string[]; servings: number };
export type AdvancedInput = { restaurant: string; menu: MenuItem[]; posOrders: PosOrder[] };

/**
 * UC-646 (Advanced path): the bundle is the dish pair most often ordered together at multi-serving quantities
 * (2 or more servings) in the restaurant's POS data. A dish never co-ordered at multi-serving quantities is not chosen.
 */
export function draftAdvancedBundle(input: AdvancedInput): DraftResult {
  const prices = new Map(input.menu.map((m) => [m.dish, m]));
  const pairs = new Map<string, { a: string; b: string; servings: number[] }>();
  for (const o of input.posOrders) {
    if (o.servings < 2) continue;
    const ds = [...new Set(o.dishes)].filter((d) => prices.has(d)).sort();
    for (let i = 0; i < ds.length; i++) for (let j = i + 1; j < ds.length; j++) {
      const k = `${ds[i]}|${ds[j]}`;
      const p = pairs.get(k) ?? { a: ds[i], b: ds[j], servings: [] };
      p.servings.push(o.servings);
      pairs.set(k, p);
    }
  }
  const best = [...pairs.values()].sort((x, y) => y.servings.length - x.servings.length)[0];
  if (!best) throw new Error("No dishes were ordered together at multi-serving quantities in the POS data");
  const typical = Math.min(...best.servings); // the proven serving size: the smallest size the combo is proven at
  const serves: Serves = typical >= 6 ? "6+" : (String(typical) as Serves);
  const picks = [prices.get(best.a)!, prices.get(best.b)!];
  return { draft: { source: "hunter", drop: bundleDrop(input.restaurant, picks, serves), signals: [`${best.a} + ${best.b}: ordered together ${best.servings.length} time(s) at ${typical}+ servings in POS data`] }, dataRequests: [] };
}

export type FactKind = "aggregate" | "review" | "pos";
export type Fact = { text: string; kind: FactKind; committed: boolean };
export type Playbook = { cuisine: string; facts: string[] };
export type RestaurantRecord = {
  restaurant: string; cuisine: string; menu: MenuItem[]; reviewEvidence: Review[];
  posCombos: string[]; dropOutcomes: string[]; facts: Fact[]; drafts: HunterDraft[];
};

const clone = <T>(v: T): T => structuredClone(v);

export function createHunterStore() {
  const playbooks = new Map<string, Playbook>();
  const records = new Map<string, RestaurantRecord>();

  const playbookFor = (cuisine: string): Playbook => {
    let p = playbooks.get(cuisine);
    if (!p) { p = { cuisine, facts: [] }; playbooks.set(cuisine, p); }
    return p;
  };
  const must = (id: string) => {
    const r = records.get(id);
    if (!r) throw new Error(`No record for ${id}`);
    return r;
  };

  return {
    /** UC-695: one playbook per cuisine, shared by every restaurant of that cuisine. */
    readPlaybook: (cuisine: string): Playbook => clone(playbookFor(cuisine)),
    /** UC-696: creates this restaurant's private record. */
    createRecord(id: string, init: { cuisine: string; menu?: MenuItem[]; reviewEvidence?: Review[]; posCombos?: string[]; dropOutcomes?: string[] }): void {
      if (records.has(id)) throw new Error(`Record already exists for ${id}`);
      playbookFor(init.cuisine);
      records.set(id, { restaurant: id, cuisine: init.cuisine, menu: clone(init.menu ?? []), reviewEvidence: clone(init.reviewEvidence ?? []), posCombos: clone(init.posCombos ?? []), dropOutcomes: clone(init.dropOutcomes ?? []), facts: [], drafts: [] });
    },
    /** The only read path to a record: one restaurant's id yields one restaurant's record. */
    readRecord: (id: string): RestaurantRecord => clone(must(id)),
    /** An edit is staged (uncommitted) until commitFacts; staged facts never graduate. */
    stageFact(id: string, text: string, kind: FactKind): void { must(id).facts.push({ text, kind, committed: false }); },
    commitFacts(id: string): void { for (const f of must(id).facts) f.committed = true; },
    /**
     * UC-697: graduates committed aggregate and review-derived facts into the cuisine playbook.
     * POS-traceable facts and uncommitted facts stay in the record. Returns the graduated texts.
     */
    graduate(id: string): string[] {
      const r = must(id);
      const pb = playbookFor(r.cuisine);
      const out: string[] = [];
      for (const f of r.facts) {
        if (!f.committed || f.kind === "pos") continue;
        if (!pb.facts.includes(f.text)) pb.facts.push(f.text);
        out.push(f.text);
      }
      return out;
    },
    /** UC-694/698: stores a Hunter draft; never overwrites an earlier draft. */
    addHunterDraft(id: string, input: DraftInput): DraftResult {
      const res = draftBundle(input);
      must(id).drafts.push(res.draft);
      return res;
    },
    /** UC-646: stores an Advanced-path draft built from this restaurant's POS co-orders. */
    addAdvancedDraft(id: string, input: AdvancedInput): DraftResult {
      const res = draftAdvancedBundle(input);
      must(id).drafts.push(res.draft);
      return res;
    },
    /** UC-698: a human-supplied draft is stored as an unpublished draft alongside any Hunter draft. */
    addHumanDraft(id: string, input: DropInput): HunterDraft {
      const draft: HunterDraft = { source: "human", drop: createDrop(input), signals: [] };
      must(id).drafts.push(draft);
      return clone(draft);
    },
  };
}
