/** Issue #29 - Studio Discover view. Tests carry [#29 RD-NN]. */
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

const rows = readFileSync("data/scout/frisco-indian-shortlist.md", "utf8")
  .split("\n")
  .filter((l) => /^\| \d+ \|/.test(l))
  .map((l) => l.split("|").map((s) => s.trim()));

test.beforeEach(async ({ page }) => {
  await page.goto("/studio/discover");
});

test("[#29 RD-01] [#29 RD-06] renders every file entry in order with matching name, rating, reviews", async ({ page }) => {
  const entries = page.getByTestId("entry");
  await expect(entries).toHaveCount(rows.length);
  for (let i = 0; i < rows.length; i++) {
    const e = entries.nth(i);
    await expect(e.getByTestId("entry-name")).toHaveText(`${i + 1}. ${rows[i][2]}`);
    await expect(e.getByTestId("entry-rating")).toContainText(rows[i][4].split(" ")[0]);
    await expect(e.getByTestId("entry-reviews")).toContainText(`${rows[i][5].split(" ")[0]} reviews`);
  }
});

test("[#29 RD-02] [#29 RD-07] each entry shows primary info, then evidence and reason", async ({ page }) => {
  const e = page.getByTestId("entry").first();
  await expect(e.getByTestId("entry-cuisine")).toHaveText("Indian");
  await expect(e.getByTestId("entry-takeout-fit")).toContainText("Yes");
  await expect(e.getByTestId("evidence").first()).toBeVisible();
  await expect(e.getByTestId("reason").first()).toBeVisible();
  const box = async (id: string) => (await e.getByTestId(id).first().boundingBox())!;
  expect((await box("entry-takeout-fit")).y).toBeLessThan((await box("reason")).y);
});

test("[#29 RD-03] shows the ranking rule", async ({ page }) => {
  await expect(page.getByTestId("ranking-rule")).toContainText("no red flags first");
});

test("[#29 RD-04] [#29 RD-08] every fact has a child anchor with href opening in a new tab", async ({ page }) => {
  const facts = page.locator('[data-testid="entry-rating"], [data-testid="entry-reviews"], [data-testid="evidence"], [data-testid="reason"]');
  const n = await facts.count();
  expect(n).toBeGreaterThan(0);
  for (let i = 0; i < n; i++) {
    const a = facts.nth(i).locator("a");
    await expect(a.first()).toHaveAttribute("href", /^https?:\/\/.+/);
    await expect(a.first()).toHaveAttribute("target", "_blank");
    await expect(a.first()).toHaveAttribute("rel", "noopener noreferrer");
  }
});

test("[#29 RD-05] single column, no horizontal overflow, 44px tap targets on a phone", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile-chromium", "phone-only check");
  await page.setViewportSize({ width: 375, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  const lefts = await page.getByTestId("entry").evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().left)));
  expect(new Set(lefts).size).toBe(1);
  const targets = page.locator("header, main").locator("a, button").filter({ visible: true });
  const n = await targets.count();
  for (let i = 0; i < n; i++) {
    const b = (await targets.nth(i).boundingBox())!;
    expect(b.height, `target ${i} height`).toBeGreaterThanOrEqual(44);
    expect(b.width, `target ${i} width`).toBeGreaterThanOrEqual(44);
  }
});

test("[#29 RD-09] an entry with no red flags says so", async ({ page }) => {
  await expect(page.getByTestId("no-red-flags").first()).toHaveText("No red flags");
});

test("[#29 RD-10] page contains no injected script or raw markdown tables", async ({ page }) => {
  await expect(page.locator("main script")).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText("[source](");
});

test("[#29 RD-11] [#29 RD-12] needs review until a pick, then shows the picked merchant; source stated", async ({ page }) => {
  await expect(page.getByTestId("shortlist-status")).toContainText("Needs review");
  await expect(page.getByTestId("data-source")).toContainText("data/scout/frisco-indian-shortlist.md");
  await expect(page.getByTestId("pick")).toHaveCount(rows.length);
  await page.getByTestId("pick").nth(1).click();
  const status = page.getByTestId("shortlist-status");
  await expect(status).toContainText(`Picked for a Hunter run: ${rows[1][2]}`);
  await expect(status).not.toContainText("Needs review");
  await expect(page.getByTestId("picked-badge")).toHaveCount(1);
});
