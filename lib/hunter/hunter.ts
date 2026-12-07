/**
 * Issue #96 (H1a) - Hunter two-layer data architecture (UC-694-698, UC-634, UC-641).
 * One shared playbook per cuisine; one siloed record per restaurant. The silo is enforced by closure:
 * the only way to a record is readRecord(restaurantId), which returns a copy of that one record.
 * Nothing here publishes: drafts are unpublished Drop records until the two human gates pass (process, not code).
 */
import { createDrop, formatCents, type Drop, type DropInput } from "../drops/drop";

export type MenuItem = { dish: string; priceCents: number };
export type Review = { text: string; dishes: string[]; sentiment: "praise" | "disappoint" };

/** Draft input is menu + public reviews only. There is deliberately no field for sales or invoice data. */
export type DraftInput = { restaurant: string; menu: MenuItem[]; reviews: Review[] };
export type HunterDraft = { source: "hunter" | "human"; drop: Drop; signals: string[] };
export type DraftResult = { draft: HunterDraft; dataRequests: string[] };

/** UC-694 / UC-634: a bundle draft from menu + reviews alone; never asks for sales or invoice data. */
export function draftBundle(input: DraftInput): DraftResult {
  const praised = new Map<string, number>();
  for (const r of input.reviews) if (r.sentiment === "praise") for (const d of r.dishes) praised.set(d, (praised.get(d) ?? 0) + 1);
  const rank = (m: MenuItem) => praised.get(m.dish) ?? 0;
  const picks = [...input.menu].sort((a, b) => rank(b) - rank(a)).slice(0, 2);
  if (picks.length < 2) throw new Error("A bundle needs at least two menu dishes");
  const sum = picks.reduce((s, m) => s + m.priceCents, 0);
  const signals = picks.map((m) => `${m.dish}: praised in ${rank(m)} public review(s)`);
  const drop = createDrop({
    restaurant: input.restaurant,
    dishName: picks.map((m) => m.dish).join(" + "),
    description: `Bundle of ${picks.map((m) => `${m.dish} (${formatCents(m.priceCents)})`).join(" and ")}`,
    portion: picks.map((m) => m.dish).join(", "),
    dropType: "bundle", serves: "2", mediaUrl: "", mediaKind: "",
    priceText: formatCents(sum), regularPriceText: formatCents(sum), maxQtyText: "10",
  });
  return { draft: { source: "hunter", drop, signals }, dataRequests: [] };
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
    /** UC-698: a human-supplied draft is stored as an unpublished draft alongside any Hunter draft. */
    addHumanDraft(id: string, input: DropInput): HunterDraft {
      const draft: HunterDraft = { source: "human", drop: createDrop(input), signals: [] };
      must(id).drafts.push(draft);
      return clone(draft);
    },
  };
}
