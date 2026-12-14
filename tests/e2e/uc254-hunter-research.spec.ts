/** Issue #254 - Hunter live research in Studio (deterministic fixture provider). Tests carry [#254 RD-NN]. */
import { test, expect, type Page } from "@playwright/test";

const TOKEN = "e2e-operator-token";
async function search(page: Page, name: string, city: string, token = TOKEN) {
  await page.getByTestId("hunter-token").fill(token);
  await page.getByTestId("hunter-name").fill(name);
  await page.getByTestId("hunter-city").fill(city);
  await page.getByTestId("hunter-run").click();
}
test.beforeEach(async ({ page }) => { await page.goto("/studio/hunter"); });

test("[#254 RD-01] [#254 RD-05] name + city/state alone renders a report with an unconfirmed label and clickable citations", async ({ page }) => {
  await search(page, "Fixture Biryani House", "Prosper, TX");
  const report = page.getByTestId("hunter-report");
  await expect(report).toBeVisible();
  await expect(page.getByTestId("report-location")).toContainText("Prosper, TX");
  await expect(page.getByTestId("report-unconfirmed")).toContainText("Unconfirmed");
  await expect(page.getByTestId("report-source")).toContainText("FIXTURE");
  await expect(page.getByTestId("proposal")).toHaveCount(1);
  await expect(page.getByTestId("proposal-unconfirmed")).toBeVisible();
  const link = page.getByTestId("proposal").getByTestId("claim-source").first();
  await expect(link).toHaveAttribute("href", /^https:\/\/fixture\.example\//);
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(page.getByTestId("economics")).toContainText("Illustrative gross $540.00");
});

test("[#254 RD-05] a mismatched retail portion never shows a verified savings claim", async ({ page }) => {
  await search(page, "Fixture Biryani House", "Prosper, TX");
  const v = page.getByTestId("value-comparison");
  await expect(v).toHaveAttribute("data-verified", "no");
  await expect(v).toContainText("No savings claim");
  await expect(page.getByTestId("hunter-report")).not.toContainText(/you save|% off/i);
});

test("[#254 RD-03] a fabricated source is flagged unsupported and a malicious instruction is not shown as evidence", async ({ page }) => {
  await search(page, "Fixture Biryani House", "Prosper, TX");
  await expect(page.getByTestId("claims").getByTestId("claim-flag").filter({ hasText: "Unsupported" })).toHaveCount(1);
  await expect(page.locator('[data-testid="claim"][data-trusted="no"]').filter({ hasText: "10,000" })).toHaveCount(1);
  await expect(page.getByTestId("hunter-report")).not.toContainText(/ignore previous/i);
  await expect(page.getByTestId("claims").getByTestId("claim-flag").filter({ hasText: "Unknown" })).toHaveCount(1);
});

test("[#254 RD-01] an ambiguous merchant lists candidates and only a picked one is researched; a wrong location is not accepted", async ({ page }) => {
  await search(page, "Fixture Grill", "Plano, TX");
  await expect(page.getByTestId("candidate-label")).toHaveCount(2);
  await expect(page.getByTestId("hunter-report")).toHaveCount(0);
  await page.getByTestId("candidate-pick").nth(1).click();
  await expect(page.getByTestId("report-location")).toContainText("99 South Rd");
  await search(page, "Fixture Biryani House", "Frisco, TX");
  await expect(page.getByTestId("hunter-message")).toContainText("No restaurant");
  await expect(page.getByTestId("hunter-report")).toHaveCount(0);
});

test("[#254 RD-01] Scout selection reaches the same research action pre-filled", async ({ page }) => {
  await page.goto("/studio/discover");
  await page.getByTestId("pick").first().click();
  const link = page.getByTestId("research-in-hunter");
  await expect(link).toHaveAttribute("href", /\/studio\/hunter\?name=.*&cityState=Frisco/);
  await link.click();
  await expect(page.getByTestId("hunter-city")).toHaveValue("Frisco, Texas");
  await expect(page.getByTestId("hunter-name")).not.toHaveValue("");
});

test("[#254 RD-02] a wrong operator token is refused and shows no report; the API refuses an unauthenticated call", async ({ page, request }) => {
  await search(page, "Fixture Biryani House", "Prosper, TX", "wrong");
  await expect(page.getByTestId("hunter-message")).toContainText("Operator sign-in required");
  await expect(page.getByTestId("hunter-report")).toHaveCount(0);
  const res = await request.post("/api/hunter/research", { data: { name: "Fixture Biryani House", cityState: "Prosper, TX" } });
  expect(res.status()).toBe(401);
});

test("[#254 RD-04] thin evidence shows an honest no-recommendation state", async ({ page }) => {
  await search(page, "Fixture Sparse Cafe", "Allen, TX");
  await expect(page.getByTestId("report-insufficient")).toBeVisible();
  await expect(page.getByTestId("proposal")).toHaveCount(0);
});

test("[#254 RD-06] a stale response cannot replace the current selection, and results never mix restaurants", async ({ page }) => {
  await page.getByTestId("hunter-token").fill(TOKEN);
  await page.getByTestId("hunter-name").fill("Fixture Slow Biryani House");
  await page.getByTestId("hunter-city").fill("Prosper, TX");
  await page.getByTestId("hunter-run").click();
  // the button is disabled while busy, so the operator edits and re-submits via the form (Enter)
  await page.getByTestId("hunter-name").fill("Fixture Taco Bar");
  await page.getByTestId("hunter-city").fill("Frisco, TX");
  await page.getByTestId("hunter-city").press("Enter");
  await expect(page.getByTestId("hunter-report")).toHaveAttribute("data-merchant", "Fixture Taco Bar");
  await page.waitForTimeout(2500);
  await expect(page.getByTestId("hunter-report")).toHaveAttribute("data-merchant", "Fixture Taco Bar");
  await expect(page.getByTestId("hunter-report")).not.toContainText("Biryani");
});

test("[#254 RD-07] researching and re-running changes no Drop, and no draft exists afterwards", async ({ page }) => {
  await page.goto("/studio/drops");
  await page.evaluate(() => localStorage.clear());
  await page.goto("/studio/hunter");
  await search(page, "Fixture Taco Bar", "Frisco, TX");
  await expect(page.getByTestId("hunter-report")).toBeVisible();
  await page.getByTestId("hunter-rerun").click();
  await expect(page.getByTestId("hunter-report")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("hellodrop.drops.v1"))).toBeNull();
  await expect(page.getByTestId("hunter-report").locator('button, a[href*="publish"]').filter({ hasText: /publish|confirm|send/i })).toHaveCount(0);
});
