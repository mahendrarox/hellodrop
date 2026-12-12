/**
 * Acceptance tests for the Scout shortlist (Issue #23, S-01..S-09).
 * Fixtures are fabricated; the CLI test runs the real command on the committed candidates.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import {
  buildShortlist, effectiveRedFlags, evidenceProblem, renderMarkdown, resolveArea, resolveCuisine,
  type Candidate,
} from "../../lib/scout/shortlist.ts";

const ROOT = resolve(import.meta.dirname, "../..");

const mk = (name: string, o: { rating?: number; reviews?: number; takeout?: boolean; redFlags?: Candidate["redFlags"]; permanentlyClosed?: Candidate["permanentlyClosed"] } = {}): Candidate => {
  const url = `https://example.com/${name.replace(/\W+/g, "-")}`;
  return {
    name, cuisine: "Indian",
    rating: { value: o.rating ?? 4, sourceUrl: url },
    reviewVolume: { value: o.reviews ?? 10, sourceUrl: url },
    takeout: { fit: o.takeout ?? true, evidence: "Listing says take-out: yes", sourceUrl: url },
    redFlags: o.redFlags ?? [],
    pitch: { claims: [{ text: "A reason to talk", sourceUrl: url }] },
    ...(o.permanentlyClosed ? { permanentlyClosed: o.permanentlyClosed } : {}),
  };
};
const names = (c: Candidate[]) => c.map((x) => x.name);
const flag = { kind: "food-safety", evidence: "14 violations", sourceUrl: "https://example.com/insp" };

describe("scout shortlist", () => {
  test("[#23 RD-02] ranking is lexicographic: flags, takeout, rating, reviews, name", () => {
    const input = [
      mk("Zed", { rating: 4, reviews: 5 }),
      mk("Flagged", { rating: 5, reviews: 999, redFlags: [flag] }),
      mk("NoTakeout", { rating: 5, reviews: 999, takeout: false }),
      mk("LowRating", { rating: 3.5 }),
      mk("MoreReviews", { rating: 4, reviews: 50 }),
      mk("Alpha", { rating: 4, reviews: 5 }),
    ];
    const r = buildShortlist(input, "Indian");
    assert.deepEqual(names(r.entries), ["MoreReviews", "Alpha", "Zed", "LowRating", "Flagged", "NoTakeout"]);
  });

  test("[#23 RD-02] same input gives the same order regardless of input order", () => {
    const input = [mk("B"), mk("A"), mk("C", { rating: 5 }), mk("D", { redFlags: [flag] })];
    const a = names(buildShortlist(input, "Indian").entries);
    const b = names(buildShortlist([...input].reverse(), "Indian").entries);
    assert.deepEqual(a, b);
    assert.deepEqual(a, ["C", "A", "B", "D"]);
  });

  test("[#23 RD-07] red-flagged entries rank last but stay listed with evidence", () => {
    const r = buildShortlist([mk("Bad", { rating: 5, redFlags: [flag] }), mk("Ok", { rating: 3.5 })], "Indian");
    assert.deepEqual(names(r.entries), ["Ok", "Bad"]);
    const md = renderMarkdown(resolveArea("Frisco"), "Indian", r);
    assert.match(md, /14 violations/);
    assert.match(md, /https:\/\/example\.com\/insp/);
  });

  test("[#23 RD-07] a verified permanently closed restaurant is excluded entirely", () => {
    const closed = mk("Gone", { rating: 5, permanentlyClosed: { verified: true, sourceUrl: "https://example.com/closed" } });
    const r = buildShortlist([closed, mk("Open")], "Indian");
    assert.deepEqual(names(r.entries), ["Open"]);
    assert.equal(r.excluded[0].name, "Gone");
  });

  test("[#23 RD-03] negative control: an evidence-less entry is rejected", () => {
    const noSource = { ...mk("NoSrc"), rating: { value: 4.5, sourceUrl: "" } };
    const noTakeoutEvidence = { ...mk("NoTO"), takeout: { fit: true, evidence: "", sourceUrl: "https://example.com/x" } };
    const r = buildShortlist([noSource, noTakeoutEvidence, mk("Good")], "Indian");
    assert.deepEqual(names(r.entries), ["Good"]);
    assert.deepEqual(r.rejected.map((x) => x.name).sort(), ["NoSrc", "NoTO"]);
  });

  test("[#23 RD-03] a permanently closed restaurant is excluded even if otherwise strong", () => {
    const closed = mk("Shut", { rating: 5, reviews: 9999, permanentlyClosed: { verified: true, sourceUrl: "https://example.com/c" } });
    assert.equal(buildShortlist([closed], "Indian").entries.length, 0);
  });

  test("[#23 RD-08] rating and review volume must come from the same listing", () => {
    const split = { ...mk("Split"), reviewVolume: { value: 10, sourceUrl: "https://example.com/other" } };
    assert.match(evidenceProblem(split) ?? "", /same listing/);
    assert.equal(buildShortlist([split], "Indian").entries.length, 0);
  });

  test("[#23 RD-08] every material fact needs a cited http(s) source, none invented", () => {
    assert.equal(evidenceProblem(mk("Fine")), null);
    assert.ok(evidenceProblem({ ...mk("A"), redFlags: [{ kind: "x", evidence: "y", sourceUrl: "not a url" }] }));
    assert.ok(evidenceProblem({ ...mk("B"), pitch: { claims: [] } }));
    assert.ok(evidenceProblem({ ...mk("C"), rating: { value: NaN, sourceUrl: "https://example.com/c" } }));
  });

  test("[#23 RD-05] area and cuisine are validated against the spec hierarchy and cuisine list", () => {
    const a = resolveArea("frisco");
    assert.deepEqual([a.state, a.metroplex, a.subCity], ["Texas", "Dallas-Fort Worth Metroplex", "Frisco"]);
    assert.equal(resolveCuisine("indian"), "Indian");
    for (const c of ["Indian", "Pizza", "Thai", "Mexican", "Chinese", "Other"]) assert.equal(resolveCuisine(c), c);
    assert.throws(() => resolveCuisine("Sushi"));
    assert.throws(() => resolveArea("Atlantis"));
  });
});

describe("scout command on the committed Frisco / Indian candidates", () => {
  const out = resolve(ROOT, "data/scout/frisco-indian-shortlist.md");
  const run = () =>
    execFileSync("node", ["--import", "tsx", "scripts/scout-shortlist.ts", "--area", "Frisco", "--cuisine", "Indian"], {
      cwd: ROOT, encoding: "utf8",
    });

  test("[#23 RD-05] command takes --area and --cuisine and writes the shortlist file", () => {
    run();
    assert.ok(existsSync(out));
    assert.throws(() =>
      execFileSync("node", ["--import", "tsx", "scripts/scout-shortlist.ts", "--area", "Frisco"], { cwd: ROOT, stdio: "pipe" }));
  });

  test("[#23 RD-01] produces a 10-entry shortlist with a source URL on every fact", () => {
    run();
    const rows = readFileSync(out, "utf8").split("\n").filter((l) => /^\| \d+ \|/.test(l));
    assert.equal(rows.length, 10);
    for (const row of rows) {
      const cells = row.split(/(?<!\\)\|/).slice(1, -1).map((s) => s.trim());
      assert.equal(cells.length, 8);
      for (const i of [3, 4, 5]) assert.match(cells[i], /\]\(https?:\/\//, `row "${cells[1]}" cell ${i} lacks source`);
    }
  });

  test("[#23 RD-06] every entry carries all S-02 fields", () => {
    run();
    const rows = readFileSync(out, "utf8").split("\n").filter((l) => /^\| \d+ \|/.test(l));
    for (const row of rows) {
      const cells = row.split(/(?<!\\)\|/).slice(1, -1).map((s) => s.trim());
      assert.ok(cells[1], "name");
      assert.equal(cells[2], "Indian");
      assert.match(cells[3], /^\d\.\d \(\[source\]/);
      assert.match(cells[4], /^\d+ \(\[source\]/);
      assert.match(cells[5], /^(Yes|No): .+\[source\]/);
      assert.ok(cells[6], "red flags column (None found or flag with evidence)");
      assert.ok(cells[7].length > 10, "pitch");
    }
  });

  test("[#23 RD-01] output is deterministic and the closed restaurant is not listed", () => {
    run();
    const first = readFileSync(out, "utf8");
    run();
    assert.equal(readFileSync(out, "utf8"), first);
    assert.ok(!/\| 1947 Indian/.test(first));
    assert.match(first, /1947 Indian Vegetarian Cuisine: verified permanently closed/);
  });

  test("[#23 RD-09] hand-launched and read-only: no schedule, no network, no secrets in the Scout code", () => {
    const wf = resolve(ROOT, ".github/workflows");
    for (const f of existsSync(wf) ? readdirSync(wf) : []) {
      assert.doesNotMatch(readFileSync(resolve(wf, f), "utf8"), /scout[:-]shortlist/i, `${f} must not run Scout`);
    }
    const pkg = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8"));
    assert.ok(pkg.scripts["scout:shortlist"]);
    for (const k of ["postinstall", "prepare", "prestart"]) assert.ok(!String(pkg.scripts[k] ?? "").includes("scout"));
    for (const f of ["lib/scout/shortlist.ts", "scripts/scout-shortlist.ts"]) {
      const src = readFileSync(resolve(ROOT, f), "utf8");
      assert.doesNotMatch(src, /fetch\(|node:https?|node:net|process\.env|cron|setInterval/);
    }
  });

  test("[#23 RD-04] the pre-PR gate script and the committed shortlist both exist", () => {
    const pkg = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8"));
    assert.match(pkg.scripts["validate:prepr"], /test:e2e/);
    assert.ok(existsSync(out));
  });
});

describe("pitch citations (Issue #25)", () => {
  const out = resolve(ROOT, "data/scout/frisco-indian-shortlist.md");
  const rows = () => {
    execFileSync("node", ["--import", "tsx", "scripts/scout-shortlist.ts", "--area", "Frisco", "--cuisine", "Indian"], { cwd: ROOT });
    return readFileSync(out, "utf8").split("\n").filter((l) => /^\| \d+ \|/.test(l))
      .map((r) => r.split(/(?<!\\)\|/).slice(1, -1).map((s) => s.trim()));
  };

  test("[#25 RD-01] every pitch claim renders with a source URL beside it", () => {
    for (const cells of rows()) {
      for (const part of cells[7].split("; ")) assert.match(part, /\(\[source\]\(https?:\/\/[^)]+\)\)$/, `${cells[1]}: "${part}"`);
    }
  });

  test("[#25 RD-01] pitch claims are stored with their own source and rendered next to the claim", () => {
    const c = mk("Cited");
    c.pitch = { claims: [{ text: "Has a patio", sourceUrl: "https://example.com/patio" }] };
    const md = renderMarkdown(resolveArea("Frisco"), "Indian", buildShortlist([c], "Indian"));
    assert.match(md, /Has a patio \(\[source\]\(https:\/\/example\.com\/patio\)\)/);
  });

  test("[#25 RD-02] the three named claims are removed from the pitch", () => {
    const md = readFileSync(out, "utf8");
    rows();
    const text = readFileSync(out, "utf8");
    assert.ok(md.length > 0);
    assert.doesNotMatch(text, /\$19\.99/);
    assert.doesNotMatch(text, /8:30 AM/);
    assert.doesNotMatch(text, /1 AM/);
  });

  test("[#25 RD-03] validator rejects an uncited price, and a claim with no source", () => {
    const priced = { ...mk("Priced"), pitch: "Weekday lunch buffet for $19.99" } as unknown as Candidate;
    assert.ok(evidenceProblem(priced));
    const r = buildShortlist([priced], "Indian");
    assert.equal(r.entries.length, 0);
    assert.equal(r.rejected.length, 1);
    const noUrl = { ...mk("NoUrl"), pitch: { claims: [{ text: "Buffet for $19.99", sourceUrl: "" }] } };
    assert.match(evidenceProblem(noUrl) ?? "", /cited source/);
    const badUrl = { ...mk("BadUrl"), pitch: { claims: [{ text: "Open till 1 AM", sourceUrl: "not a url" }] } };
    assert.ok(evidenceProblem(badUrl));
  });

  // Stale before #55: the old rule flagged only listed evidence, so the food-safety-flagged
  // Red Hot Chilli Pepper (3.5) fell outside the top 10. Rating <3.5 is now a red flag too, so it
  // ranks first among the flagged entries and Bawarchi Biryanis (3.0) drops off.
  test("[#25 RD-04] [#55 RD-04] shortlist order, ratings and exclusions follow the widened red-flag rule", () => {
    const got = rows().map((c) => c[1]);
    assert.deepEqual(got, ["Athidhi Aalayam", "Panj Tara", "Roti Grill", "Annapoorna Kitchen", "The Flavor Lounge",
      "Red Hot Chilli Pepper, Frisco", "Dwaraka Curry Point", "Hyderabad House Biryani Place", "Chennai Cafe", "A2B Vegetarian Restaurant"]);
    assert.match(readFileSync(out, "utf8"), /1947 Indian Vegetarian Cuisine: verified permanently closed/);
  });

  test("[#55 RD-03] bad reviews: rating below 3.5 or a recent 1-star pattern is a red flag with its reason", () => {
    const low = effectiveRedFlags(mk("Low", { rating: 3.4 }));
    assert.deepEqual(low.map((f) => f.kind), ["bad-reviews"]);
    assert.match(low[0].evidence, /3\.4 is below 3\.5/);
    assert.equal(effectiveRedFlags(mk("Edge", { rating: 3.5 })).length, 0);
    const few = { ...mk("Few"), recentOneStarReviews: { count: 2, sourceUrl: "https://example.com/few" } };
    assert.equal(effectiveRedFlags(few).length, 0);
    const many = { ...mk("Many"), recentOneStarReviews: { count: 3, sourceUrl: "https://example.com/many" } };
    const f = effectiveRedFlags(many);
    assert.equal(f.length, 1);
    assert.match(f[0].evidence, /3 recent 1-star reviews/);
    assert.equal(f[0].sourceUrl, "https://example.com/many");
    assert.ok(evidenceProblem({ ...mk("Bad"), recentOneStarReviews: { count: 3, sourceUrl: "" } }));
  });

  test("[#55 RD-03] fraud, hygiene and other reputation-risk evidence, and no takeout, each show a reason", () => {
    const fraud = { kind: "fraud", evidence: "Fake reviews found", sourceUrl: "https://example.com/fraud" };
    const risk = { kind: "reputation-risk", evidence: "Misleading menu claims", sourceUrl: "https://example.com/risk" };
    const r = buildShortlist([mk("F", { redFlags: [fraud, risk, flag], takeout: false })], "Indian");
    const md = renderMarkdown(resolveArea("Frisco"), "Indian", r);
    for (const t of ["fraud: Fake reviews found", "reputation-risk: Misleading menu claims", "food-safety: 14 violations", "no-takeout:"])
      assert.ok(md.includes(t), t);
  });

  test("[#55 RD-04] ranking: widened flags push low-rated and 1-star-pattern entries below clean ones", () => {
    const oneStar = { ...mk("Pattern", { rating: 4.9, reviews: 900 }), recentOneStarReviews: { count: 5, sourceUrl: "https://example.com/p" } };
    const r = buildShortlist([mk("Low", { rating: 3.0, reviews: 900 }), oneStar, mk("Clean", { rating: 3.5, reviews: 1 }), mk("Fraud", { rating: 5, redFlags: [{ ...flag, kind: "fraud" }] })], "Indian");
    assert.deepEqual(names(r.entries), ["Clean", "Fraud", "Pattern", "Low"]);
  });
});
