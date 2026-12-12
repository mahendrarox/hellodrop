/** Issue #37 - Studio look and feel; Issue #47 - repair. Tests carry [#37 RD-NN] / [#47 RD-NN]. */
import { test, expect } from "@playwright/test";
import { readFileSync, readdirSync } from "node:fs";
import { prodRows, expectFullContent } from "./discover-content";

test("[#37 RD-01] [#47 RD-03] [#50 RD-05] [#55 RD-01] home page shows Studio tabs in order with Scout active", async ({ page }) => {
  await page.goto("/");
  const tabs = page.getByTestId("studio-tab");
  await expect(tabs).toHaveText(["Scout", "Agents", "Merchants", "Demand", "Customers"]);
  await expect(tabs.nth(0)).toHaveAttribute("aria-current", "page");
  await expect(tabs.nth(1)).not.toHaveAttribute("aria-current", "page");
  await expect(page.getByTestId("entry")).toHaveCount(10);
});

test("[#37 RD-02] [#47 RD-03] [#50 RD-05] Pick buttons use the HelloDrop red and the page uses DM Sans", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("pick").first()).toHaveCSS("background-color", "rgb(249, 58, 37)");
  const family = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
  expect(family).toContain("DM Sans");
});

test("[#37 RD-03] [#47 RD-02] [#50 RD-01] [#50 RD-04] [#54 RD-02] [#61 RD-04] [#55 RD-02] home page proves all 10 Scout entries in full, and Pick names the merchant", async ({ page }) => {
  await page.goto("/");
  await expect(prodRows).toHaveLength(10);
  await expectFullContent(page, prodRows);
  await expect(page.getByTestId("shortlist-status")).toContainText("Needs review");
  await page.getByTestId("pick").nth(1).click();
  await expect(page.getByTestId("shortlist-status")).toContainText(`Picked for a Hunter run: ${prodRows[1][2]}`);
  await expect(page.getByTestId("shortlist-status")).toContainText("Nothing has been contacted or published");
  await expectFullContent(page, prodRows);
});

test("[#47 RD-01] [#50 RD-04] [#54 RD-05] [#61 RD-04] [#55 RD-05] switching tabs keeps Scout's Pick and filters", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("filter-cuisine").selectOption({ index: 1 });
  const cuisine = await page.getByTestId("filter-cuisine").inputValue();
  await page.getByTestId("pick").nth(2).click();
  await expect(page.getByTestId("picked-badge")).toHaveCount(1);
  await page.getByTestId("studio-tab").filter({ hasText: "Agents" }).click();
  await expect(page.getByTestId("coming-soon")).toContainText("Agents");
  await expect(page.getByTestId("shortlist-status")).toBeHidden();
  await page.getByTestId("studio-tab").filter({ hasText: "Scout" }).click();
  await expect(page.getByTestId("coming-soon")).toHaveCount(0);
  await expect(page.getByTestId("shortlist-status")).toContainText(`Picked for a Hunter run: ${prodRows[2][2]}`);
  await expect(page.getByTestId("picked-badge")).toHaveCount(1);
  await expect(page.getByTestId("filter-cuisine")).toHaveValue(cuisine);
});

test("[#47 RD-01] [#50 RD-02] switching tabs keeps a narrowed run's exact merchant list and the stale state", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("filter-rating").nth(2).click(); // 4.5+
  await page.getByTestId("find-merchants").click();
  await expect(page.getByTestId("shortlist-ready")).toBeVisible();
  const want = prodRows.filter((r) => Number(r[4].split(" ")[0]) >= 4.5).map((r) => r[2]);
  expect(want.length).toBeGreaterThan(0);
  expect(want.length).toBeLessThan(prodRows.length);
  const names = async () => (await page.getByTestId("entry-name").allTextContents()).map((t) => t.replace(/^\d+\.\s*/, ""));
  expect(await names()).toEqual(want);
  await page.getByTestId("filter-cuisine").selectOption({ index: 1 });
  await expect(page.getByTestId("stale-notice")).toBeVisible();
  const ready = await page.getByTestId("shortlist-ready").textContent();
  const stale = await page.getByTestId("stale-notice").textContent();
  await page.getByTestId("studio-tab").filter({ hasText: "Merchants" }).click();
  await page.getByTestId("studio-tab").filter({ hasText: "Scout" }).click();
  await expect(page.getByTestId("shortlist-ready")).toHaveText(ready!);
  await expect(page.getByTestId("stale-notice")).toHaveText(stale!);
  expect(await names()).toEqual(want);
});

// Collects `path::full title` (tags stripped) for every test whose title carries `tag`.
// Reads whole files so single-quoted, backtick and multiline titles are seen too.
// Comments are blanked first (string-aware), so a commented-out test call is not counted.
function stripComments(src: string): string {
  let out = "";
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === "\"" || c === "'" || c === "`") {
      let j = i + 1;
      while (j < src.length && src[j] !== c) j += src[j] === "\\" ? 2 : 1;
      out += src.slice(i, j + 1);
      i = j + 1;
    } else if (c === "/" && src[i + 1] === "/") {
      while (i < src.length && src[i] !== "\n") i++;
    } else if (c === "/" && src[i + 1] === "*") {
      const end = src.indexOf("*/", i + 2);
      i = end < 0 ? src.length : end + 2;
      out += " ";
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

function taggedTitles(path: string, rawSource: string, tag: string): string[] {
  const source = stripComments(rawSource);
  const call = new RegExp("\\b(?:test|it)(?:\\.\\w+)*\\(\\s*([\"'`])((?:\\\\[\\s\\S]|(?!\\1)[^\\\\])*)\\1", "g");
  const out: string[] = [];
  for (const m of source.matchAll(call)) {
    if (m[2].includes(tag)) out.push(`${path}::${m[2].replace(/\[#\d+ RD-\d+\]\s*/g, "")}`);
  }
  return out;
}

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(`${dir}/${e.name}`) : /\.(spec|test)\.ts$/.test(e.name) ? [`${dir}/${e.name}`] : [],
  );

const mappingFile = "tests/e2e/uc000-discover-filters.spec.ts";
const expectedMapped = [
  "Find merchants shows scanning, then the filtered shortlist at Needs review",
  "staleness covers more than one filter change (takeout and rating) and the revert case",
  "tapping a saved find restores the complete saved filter set",
  "a Pick made during a scan does not survive: the run ends at Needs review",
].map((t) => `${mappingFile}::${t}`);
const assertMapping = (tagged: string[]) => expect([...tagged].sort()).toEqual([...expectedMapped].sort());

test("[#50 RD-03] [#61 RD-02] [#61 RD-03] [#54 RD-01] [#54 RD-03] [#54 RD-04] [#59 RD-01] [#59 RD-03] the #47 RD-04 tag covers exactly four tests across the whole suite", async () => {
  const tag = "[#47 " + "RD-04]";
  const tagged = files("tests").flatMap((f) => taggedTitles(f, readFileSync(f, "utf8"), tag));
  assertMapping(tagged);
});

test("[#59 RD-02] [#59 RD-03] the mapping check detects a fifth tag on single-quoted and multiline titles", async () => {
  const tag = "[#47 " + "RD-04]";
  const t = "te" + "st(";
  const single = t + "'[#1 RD-01] " + tag + " sneaky single-quoted', async () => {});";
  const multi = t + "\n  \"[#1 RD-02] " + tag + " sneaky multiline\",\n  async () => {});";
  const ticks = t + "`" + tag + " sneaky backtick`, async () => {});";
  expect(taggedTitles("x", single, tag)).toEqual(["x::sneaky single-quoted"]);
  expect(taggedTitles("x", multi, tag)).toEqual(["x::sneaky multiline"]);
  expect(taggedTitles("x", ticks, tag)).toEqual(["x::sneaky backtick"]);
  expect(taggedTitles("x", single + multi, tag)).toHaveLength(2);
  expect(taggedTitles("x", t + "'untagged', () => {});", tag)).toEqual([]);
});

test("[#69 RD-01] the mapping assertion rejects the four valid titles plus a fifth single-quoted title", async () => {
  const tag = "[#47 " + "RD-04]";
  const t = "te" + "st(";
  const fifth = t + "'" + tag + " sneaky fifth', async () => {});";
  const four = expectedMapped.map((e) => t + "'" + tag + " " + e.split("::")[1] + "', () => {});").join("\n");
  assertMapping(taggedTitles(mappingFile, four, tag));
  const withFifth = taggedTitles(mappingFile, four + "\n" + fifth, tag);
  expect(withFifth).toHaveLength(5);
  expect(() => assertMapping(withFifth)).toThrow();
});

test("[#69 RD-02] the mapping assertion rejects the four valid titles plus a fifth backtick title containing a newline", async () => {
  const tag = "[#47 " + "RD-04]";
  const t = "te" + "st(";
  const four = expectedMapped.map((e) => t + "'" + tag + " " + e.split("::")[1] + "', () => {});").join("\n");
  const fifth = t + "`" + tag + " sneaky\nfifth`, async () => {});";
  const withFifth = taggedTitles(mappingFile, four + "\n" + fifth, tag);
  expect(withFifth).toHaveLength(5);
  expect(() => assertMapping(withFifth)).toThrow();
});

test("[#69 RD-03] a commented-out tagged test call is not counted, so the mapping fails", async () => {
  const tag = "[#47 " + "RD-04]";
  const t = "te" + "st(";
  const call = (e: string) => t + "'" + tag + " " + e.split("::")[1] + "', () => {});";
  const all = expectedMapped.map(call);
  assertMapping(taggedTitles(mappingFile, all.join("\n"), tag));
  const lineOut = [`// ${all[0]}`, ...all.slice(1)].join("\n");
  expect(taggedTitles(mappingFile, lineOut, tag)).toHaveLength(3);
  expect(() => assertMapping(taggedTitles(mappingFile, lineOut, tag))).toThrow();
  const blockOut = [`/* ${all[1]}\n*/`, all[0], ...all.slice(2)].join("\n");
  expect(() => assertMapping(taggedTitles(mappingFile, blockOut, tag))).toThrow();
  expect(taggedTitles("x", t + "'" + tag + " see http://a.b', () => {});", tag)).toEqual(["x::see http://a.b"]);
});

test("[#37 RD-04] [#47 RD-03] [#50 RD-05] [#55 RD-01] non-Scout tabs show a coming-soon state", async ({ page }) => {
  await page.goto("/");
  for (const name of ["Agents", "Merchants", "Demand", "Customers"]) {
    await page.getByTestId("studio-tab").filter({ hasText: name }).click();
    await expect(page.getByTestId("coming-soon")).toContainText(name);
    await expect(page.getByTestId("coming-soon")).toContainText("Coming soon");
    await expect(page.getByTestId("studio-nav")).toBeVisible();
  }
  await page.getByTestId("studio-tab").first().click();
  await expect(page.getByTestId("entry")).toHaveCount(10);
});

test("[#37 RD-05] [#47 RD-05] [#50 RD-05] 375px: single column, no horizontal overflow, 44px tap targets", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile-chromium", "phone-only check");
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  const lefts = await page.getByTestId("entry").evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().left)));
  expect(new Set(lefts).size).toBe(1);
  const targets = page.locator("a, button, input, select, textarea");
  const n = await targets.count();
  expect(await page.locator("input, select").count()).toBeGreaterThan(0);
  for (let i = 0; i < n; i++) {
    const b = (await targets.nth(i).boundingBox())!;
    expect(b.height, `target ${i} height`).toBeGreaterThanOrEqual(44);
    expect(b.width, `target ${i} width`).toBeGreaterThanOrEqual(44);
  }
});

test("[#55 RD-01] the screen lives at /scout, /discover redirects to it, and no visible text says Discover", async ({ page }) => {
  await page.goto("/discover");
  await expect(page).toHaveURL(/\/scout$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Scout");
  await expect(page.getByTestId("studio-tab").first()).toHaveText("Scout");
  expect(await page.locator("body").innerText()).not.toMatch(/\bdiscover\b/i);
  await page.getByTestId("find-merchants").click();
  await expect(page.getByTestId("shortlist-ready")).toBeVisible();
  expect(await page.locator("body").innerText()).not.toMatch(/\bdiscover\b/i);
  await page.getByTestId("studio-tab").filter({ hasText: "Agents" }).click();
  expect(await page.locator("body").innerText()).not.toMatch(/\bdiscover\b/i);
});
