/** Issue #38 - Discover filters, on-demand run, saved finds. Tests carry [#38 RD-NN]. */
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parseShortlist } from "../../lib/discover/shortlist-file";
import { tableRows, prodRows, urlsOf, clean, factTexts, shownTexts, expectFullContent } from "./discover-content";
import { DiscoverList } from "../../app/discover/discover-list";

const rows = tableRows("data/scout/frisco-indian-shortlist.md");
const FIXTURE = "tests/fixtures/discover-red-flags.md"; // test-only; never read by the app
const ratingOf = (r: string[]) => Number(r[4].split(" ")[0]);

test.beforeEach(async ({ page }) => {
  await page.goto("/discover");
});

test("[#38 RD-01] renders every filter control", async ({ page }) => {
  for (const id of [
    "filter-state", "filter-metro", "filter-subcity", "filter-segment", "filter-cuisine",
    "filter-merchant-type", "filter-reviews", "filter-takeout", "filter-exclude-scouted", "find-merchants",
  ]) await expect(page.getByTestId(id)).toBeVisible();
  await expect(page.getByTestId("filter-rating")).toHaveCount(3);
  await expect(page.getByTestId("filter-state")).toHaveValue("Texas");
  await expect(page.getByTestId("filter-subcity").locator("option")).toHaveText(["Frisco", "Prosper", "Plano"]);
  await expect(page.getByTestId("filter-cuisine").locator("option")).toHaveText(
    ["Any cuisine", "Indian", "Pizza", "Thai", "Mexican", "Chinese", "Other"]);
  await expect(page.getByTestId("filter-segment").locator("option").first()).toHaveText("Family hero dish");
});

test("[#38 RD-02] [#47 RD-04] Find merchants shows scanning, then the filtered shortlist at Needs review", async ({ page }) => {
  await page.getByTestId("filter-rating").nth(2).click(); // 4.5+
  await page.getByTestId("find-merchants").click();
  await expect(page.getByTestId("run-status")).toContainText("Scanning");
  await expect(page.getByTestId("run-status")).toContainText("Shortlist ready");
  const want = rows.filter((r) => ratingOf(r) >= 4.5);
  await expect(page.getByTestId("entry")).toHaveCount(want.length);
  expect(want.length).toBeLessThan(rows.length);
  await expect(page.getByTestId("shortlist-status")).toHaveText("Needs review: waiting on your pick.");
  await expect(page.getByTestId("run-status")).toContainText("needs review");
});

test("[#38 RD-03] changing a filter after a run marks the shortlist stale until the next run", async ({ page }) => {
  await expect(page.getByTestId("stale-notice")).toHaveCount(0);
  await page.getByTestId("find-merchants").click();
  await expect(page.getByTestId("shortlist-ready")).toBeVisible();
  await expect(page.getByTestId("stale-notice")).toHaveCount(0);
  await page.getByTestId("filter-takeout").click();
  await expect(page.getByTestId("stale-notice")).toBeVisible();
  await page.getByTestId("find-merchants").click();
  await expect(page.getByTestId("shortlist-ready")).toBeVisible();
  await expect(page.getByTestId("stale-notice")).toHaveCount(0);
});

test("[#42 RD-05] [#40 RD-04] [#47 RD-04] staleness covers more than one filter change (takeout and rating) and the revert case", async ({ page }) => {
  const stale = page.getByTestId("stale-notice");
  await page.getByTestId("find-merchants").click();
  await expect(page.getByTestId("shortlist-ready")).toBeVisible();
  await page.getByTestId("filter-takeout").click();
  await expect(stale).toBeVisible();
  await page.getByTestId("filter-rating").nth(0).click(); // 4.0+
  await expect(stale).toBeVisible();
  await page.getByTestId("filter-takeout").click(); // takeout reverted, rating still changed
  await expect(stale).toBeVisible();
  await page.getByTestId("filter-rating").nth(0).click(); // everything reverted
  await expect(stale).toBeVisible();
  await page.getByTestId("find-merchants").click();
  await expect(page.getByTestId("shortlist-ready")).toBeVisible();
  await expect(stale).toHaveCount(0);
});

test("[#42 RD-05] [#40 RD-02] toggling a filter on then off keeps the shortlist stale until Find merchants is tapped", async ({ page }) => {
  await page.getByTestId("find-merchants").click();
  await expect(page.getByTestId("shortlist-ready")).toBeVisible();
  await page.getByTestId("filter-takeout").click();
  await page.getByTestId("filter-takeout").click();
  await expect(page.getByTestId("stale-notice")).toBeVisible();
  await page.getByTestId("find-merchants").click();
  await expect(page.getByTestId("shortlist-ready")).toBeVisible();
  await expect(page.getByTestId("stale-notice")).toHaveCount(0);
});

test("[#42 RD-05] [#40 RD-01] running again clears the Pick, even when the picked merchant is still listed", async ({ page }) => {
  await page.getByTestId("pick").nth(0).click();
  await expect(page.getByTestId("shortlist-status")).toContainText("Picked for a Hunter run");
  await page.getByTestId("find-merchants").click();
  await expect(page.getByTestId("shortlist-ready")).toBeVisible();
  await expect(page.getByTestId("entry")).toHaveCount(rows.length); // merchant retained
  await expect(page.getByTestId("shortlist-status")).toHaveText("Needs review: waiting on your pick.");
  await expect(page.getByTestId("picked-badge")).toHaveCount(0);
  // also with a filter that retains the picked merchant (Athidhi Aalayam is 4.5)
  await page.getByTestId("pick").nth(0).click();
  await page.getByTestId("filter-rating").nth(2).click();
  await page.getByTestId("find-merchants").click();
  await expect(page.getByTestId("shortlist-ready")).toBeVisible();
  await expect(page.getByTestId("entry-name").first()).toContainText(rows[0][2]);
  await expect(page.getByTestId("shortlist-status")).toHaveText("Needs review: waiting on your pick.");
});

test("[#38 RD-04] Save this find lists it; tapping it re-applies the filters and re-runs", async ({ page }) => {
  await page.getByTestId("filter-cuisine").selectOption("Pizza");
  await page.getByTestId("save-name").fill("Pizza nights");
  await page.getByTestId("save-find").click();
  await expect(page.getByTestId("saved-find")).toHaveText(["Pizza nights"]);
  await page.getByTestId("filter-cuisine").selectOption("Indian");
  await page.getByTestId("saved-find").click();
  await expect(page.getByTestId("filter-cuisine")).toHaveValue("Pizza");
  await expect(page.getByTestId("run-status")).toContainText("Scanning");
  await expect(page.getByTestId("shortlist-ready")).toContainText("0 matching");
  await expect(page.getByTestId("entry")).toHaveCount(0);
});

test("[#42 RD-05] [#40 RD-05] [#47 RD-04] tapping a saved find restores the complete saved filter set", async ({ page }) => {
  const rating = page.getByTestId("filter-rating");
  const chips = ["filter-reviews", "filter-takeout", "filter-exclude-scouted"].map((id) => page.getByTestId(id));
  await page.getByTestId("filter-cuisine").selectOption("Indian");
  await rating.nth(1).click(); // 4.2+
  for (const c of chips) await c.click();
  await page.getByTestId("filter-subcity").selectOption("Plano");
  await page.getByTestId("save-name").fill("Everything");
  await page.getByTestId("save-find").click();
  // change every one of them
  await page.getByTestId("filter-cuisine").selectOption("Thai");
  await rating.nth(1).click();
  await rating.nth(2).click(); // 4.5+
  for (const c of chips) await c.click();
  await page.getByTestId("filter-subcity").selectOption("Prosper");
  await page.getByTestId("saved-find").click();
  await expect(page.getByTestId("filter-cuisine")).toHaveValue("Indian");
  await expect(rating.nth(0)).toHaveAttribute("aria-pressed", "false");
  await expect(rating.nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(rating.nth(2)).toHaveAttribute("aria-pressed", "false");
  for (const c of chips) await expect(c).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("filter-subcity")).toHaveValue("Plano");
  await expect(page.getByTestId("shortlist-ready")).toContainText("in Plano, Dallas-Fort Worth Metroplex, Texas");
});

test("[#38 RD-05] Shortlist ready names the selected area and the matching count", async ({ page }) => {
  await page.getByTestId("filter-reviews").click();
  await page.getByTestId("find-merchants").click();
  const n = rows.filter((r) => Number(r[5].split(" ")[0].replace(/,/g, "")) >= 100).length;
  await expect(page.getByTestId("shortlist-ready")).toHaveText(
    `Shortlist ready: ${n} matching merchants in Frisco, Dallas-Fort Worth Metroplex, Texas.`);
  await page.getByTestId("filter-subcity").selectOption("Plano");
  await page.getByTestId("find-merchants").click();
  await expect(page.getByTestId("shortlist-ready")).toContainText("0 matching merchants in Plano, Dallas-Fort Worth Metroplex, Texas");
});

test("[#42 RD-05] [#42 RD-01] [#42 RD-02] [#40 RD-03] with no filters every entry's full content is unchanged before and after a run", async ({ page }) => {
  await expectFullContent(page);
  await page.getByTestId("find-merchants").click();
  await expect(page.getByTestId("shortlist-ready")).toContainText(`${rows.length} matching`);
  await expectFullContent(page);
});

test("[#42 RD-06] [#42 RD-01] [#42 RD-02] [#42 RD-05] [#40 RD-06] original #38 criteria hold: 10 entries in rank order, same fields, Pick works with no filters", async ({ page }) => {
  const names = async () => page.getByTestId("entry-name").allTextContents();
  const expected = rows.map((r, i) => `${i + 1}. ${r[2]}`);
  expect(rows).toHaveLength(10);
  expect(await names()).toEqual(expected);
  await expect(page.getByTestId("shortlist-status")).toHaveText("Needs review: waiting on your pick.");
  await expect(page.getByTestId("pick")).toHaveCount(rows.length);
  await page.getByTestId("find-merchants").click();
  await expect(page.getByTestId("shortlist-ready")).toContainText(`${rows.length} matching`);
  expect(await names()).toEqual(expected);
  await expectFullContent(page);
  await page.getByTestId("pick").nth(1).click();
  await expect(page.getByTestId("shortlist-status")).toContainText(`Picked for a Hunter run: ${rows[1][2]}`);
});

test("[#42 RD-03] the Pick button is disabled during a scan and tapping it does nothing", async ({ page }) => {
  await page.getByTestId("find-merchants").click();
  await expect(page.getByTestId("run-status")).toContainText("Scanning");
  const picks = page.getByTestId("pick");
  await expect(picks.first()).toBeDisabled();
  await picks.first().click({ force: true });
  await expect(page.getByTestId("picked-badge")).toHaveCount(0);
  await expect(page.getByTestId("shortlist-status")).toHaveText("Needs review: waiting on your pick.");
  await expect(page.getByTestId("shortlist-ready")).toBeVisible();
  await expect(picks.first()).toBeEnabled();
});

test("[#42 RD-04] [#47 RD-04] a Pick made during a scan does not survive: the run ends at Needs review", async ({ page }) => {
  await page.getByTestId("find-merchants").click();
  await expect(page.getByTestId("run-status")).toContainText("Scanning");
  await page.getByTestId("pick").first().click({ force: true }); // Athidhi Aalayam, survives the filter
  await expect(page.getByTestId("shortlist-ready")).toBeVisible();
  await expect(page.getByTestId("entry-name").first()).toContainText(rows[0][2]);
  await expect(page.getByTestId("shortlist-status")).toHaveText("Needs review: waiting on your pick.");
  await expect(page.getByTestId("picked-badge")).toHaveCount(0);
});

test("[#44 RD-01] [#42 RD-02] red-flag content renders in full (text, count, order, source links) for a test-only fixture", async ({ page }) => {
  const fx = tableRows(FIXTURE);
  const flagCounts = fx.map((r) => (clean(r[7]) === "None found" ? 0 : factTexts(r[7]).length));
  expect(flagCounts).toEqual([0, 3, 1]); // the fixture really has nonempty red flags
  // Render the real list component with the fixture, parsed by the real parser; no production data involved.
  const data = parseShortlist(readFileSync(FIXTURE, "utf8"));
  await page.setContent(`<!doctype html><html><body>${renderToStaticMarkup(createElement(DiscoverList, { entries: data.entries }))}</body></html>`);
  await expectFullContent(page, fx);
  const flagged = page.getByTestId("entry").nth(1);
  expect(await shownTexts(flagged.getByTestId("evidence"))).toEqual([
    "Dine-in only",
    "Health inspection score 71 in 2026",
    "Owner dispute reported",
    "Closed Mondays without notice",
  ]);
  await expect(flagged.locator("a")).toHaveCount(urlsOf(fx[1]).length);
  expect(await flagged.locator("a").evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href))).toContain(
    "https://example.test/flagged/dispute-2026");
  await expect(flagged.getByTestId("no-red-flags")).toHaveCount(0);
  await expect(page.getByTestId("entry").nth(0).getByTestId("no-red-flags")).toHaveCount(1);
});

test("[#44 RD-02] production shortlist data is unchanged: all 10 entries read None found for red flags", async ({ page }) => {
  expect(rows).toHaveLength(10);
  for (const r of rows) expect(clean(r[7])).toBe("None found");
  await expect(page.getByTestId("no-red-flags")).toHaveCount(10);
  await expect(page.getByTestId("entry").filter({ hasText: "Fixture" })).toHaveCount(0);
});

test("[#44 RD-03] the #42, #40 and #38 criteria still hold: full texts, red flags, Pick during a scan, scan race", async ({ page }) => {
  await expectFullContent(page);
  await page.getByTestId("find-merchants").click();
  await expect(page.getByTestId("run-status")).toContainText("Scanning");
  await expect(page.getByTestId("pick").first()).toBeDisabled();
  await expect(page.getByTestId("shortlist-ready")).toContainText(`${rows.length} matching`);
  await expect(page.getByTestId("shortlist-status")).toHaveText("Needs review: waiting on your pick.");
  await expectFullContent(page);
});

test("[#44 RD-04] the original #38 criteria hold: 10 entries in rank order with the same fields and Pick behavior", async ({ page }) => {
  expect(await page.getByTestId("entry-name").allTextContents()).toEqual(rows.map((r, i) => `${i + 1}. ${r[2]}`));
  await expectFullContent(page);
  await page.getByTestId("pick").nth(2).click();
  await expect(page.getByTestId("shortlist-status")).toContainText(`Picked for a Hunter run: ${rows[2][2]}`);
});

// Issue #65 - "Exclude already scouted" excludes restaurants Picked for a Hunter run.
async function runAndPickFirst(page: import("@playwright/test").Page) {
  await page.getByTestId("find-merchants").click();
  await expect(page.getByTestId("shortlist-ready")).toBeVisible();
  const name = (await page.getByTestId("entry-name").first().textContent())!.replace(/^\d+\.\s*/, "");
  await page.getByTestId("pick").first().click();
  await expect(page.getByTestId("picked-badge")).toBeVisible();
  return name;
}

test("[#65 RD-01] with Exclude already scouted on, a Picked restaurant is missing from the next run", async ({ page }) => {
  const name = await runAndPickFirst(page);
  await page.getByTestId("filter-exclude-scouted").click();
  await page.getByTestId("find-merchants").click();
  await expect(page.getByTestId("shortlist-ready")).toContainText(`${rows.length - 1} matching`);
  await expect(page.getByTestId("entry")).toHaveCount(rows.length - 1);
  await expect(page.getByTestId("entry-name").filter({ hasText: name })).toHaveCount(0);
});

test("[#65 RD-02] with the chip off, a Picked restaurant still appears in the next run", async ({ page }) => {
  const name = await runAndPickFirst(page);
  await page.getByTestId("find-merchants").click();
  await expect(page.getByTestId("shortlist-ready")).toContainText(`${rows.length} matching`);
  await expect(page.getByTestId("entry-name").filter({ hasText: name })).toHaveCount(1);
});

test("[#65 RD-03] a saved find with the chip on still excludes the Picked restaurant when restored", async ({ page }) => {
  await page.getByTestId("filter-exclude-scouted").click();
  await page.getByTestId("save-name").fill("Fresh only");
  await page.getByTestId("save-find").click();
  const name = await runAndPickFirst(page);
  await page.getByTestId("filter-exclude-scouted").click(); // change away from the saved set
  await page.getByTestId("saved-find").click();
  await expect(page.getByTestId("filter-exclude-scouted")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("shortlist-ready")).toContainText(`${rows.length - 1} matching`);
  await expect(page.getByTestId("entry-name").filter({ hasText: name })).toHaveCount(0);
});

test("[#65 RD-04] narrowing, staleness and tab-switch persistence still hold with scouted memory", async ({ page }) => {
  await page.getByTestId("filter-rating").nth(2).click(); // 4.5+
  await page.getByTestId("find-merchants").click();
  await expect(page.getByTestId("shortlist-ready")).toBeVisible();
  await expect(page.getByTestId("entry")).toHaveCount(rows.filter((r) => ratingOf(r) >= 4.5).length);
  await page.getByTestId("pick").first().click();
  await page.getByTestId("filter-exclude-scouted").click();
  await expect(page.getByTestId("stale-notice")).toBeVisible();
  await page.getByTestId("studio-tab").filter({ hasText: "Agents" }).click();
  await page.getByTestId("studio-tab").filter({ hasText: "Discover" }).click();
  await expect(page.getByTestId("filter-exclude-scouted")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("stale-notice")).toBeVisible();
  await expect(page.getByTestId("picked-badge")).toBeVisible();
});
