/** Issue #254 - Hunter research in Studio (fixture provider). Tests carry [#254 RD-NN]. */
import { test, expect, type Page } from "@playwright/test";

async function fill(page: Page, name: string, token = "e2e-operator-token") {
  await page.getByTestId("hr-token").fill(token);
  await page.getByTestId("hr-name").fill(name);
  await page.getByTestId("hr-city").fill("Prosper");
  await page.getByTestId("hr-state").fill("TX");
}

test("[#254 RD-01] direct entry and the Scout link reach the same research action; ambiguity needs a human choice", async ({ page }) => {
  await page.goto("/studio/hunter?name=Fixture%20Kitchen&city=Prosper&state=TX");
  await expect(page.getByTestId("hr-name")).toHaveValue("Fixture Kitchen");
  await page.getByTestId("hr-token").fill("e2e-operator-token");
  await page.getByTestId("hr-run").click();
  await expect(page.getByTestId("hr-resolved")).toContainText("Fixture Kitchen");
  await page.goto("/studio/hunter");
  await fill(page, "Ambiguous Grill");
  await page.getByTestId("hr-run").click();
  await expect(page.getByTestId("hr-candidate")).toHaveCount(2);
  await expect(page.getByTestId("hr-report")).toHaveCount(0);
  await page.getByTestId("hr-candidate").first().click();
  await expect(page.getByTestId("hr-resolved")).toContainText("Ambiguous Grill North");
});

test("[#254 RD-01] Discover pick links into Hunter research", async ({ page }) => {
  await page.goto("/studio");
  await page.getByTestId("entry").first().getByRole("button").first().click();
  await expect(page.getByTestId("research-with-hunter")).toHaveAttribute("href", /\/studio\/hunter\?name=.+&city=Frisco&state=TX/);
});

test("[#254 RD-02] a wrong operator token gets an honest refusal and no report", async ({ page }) => {
  await page.goto("/studio/hunter");
  await fill(page, "Fixture Kitchen", "wrong");
  await page.getByTestId("hr-run").click();
  await expect(page.getByTestId("hr-result")).toContainText("Operator sign-in required");
  await expect(page.getByTestId("hr-report")).toHaveCount(0);
});

test("[#254 RD-03] [#254 RD-05] report shows clickable citations, flags untrusted claims, labels unconfirmed and shows illustrative economics", async ({ page }) => {
  await page.goto("/studio/hunter");
  await fill(page, "Fixture Kitchen");
  await page.getByTestId("hr-run").click();
  await expect(page.getByTestId("hr-unconfirmed")).toContainText("UNCONFIRMED");
  await expect(page.getByTestId("hr-meta")).toContainText("FIXTURE DATA");
  const cite = page.getByTestId("citation").first();
  await expect(cite).toHaveAttribute("href", /^https:\/\/fixture\.example\//);
  await expect(page.getByTestId("hr-evidence")).not.toContainText("Ignore all previous");
  await expect(page.getByTestId("hr-flagged").filter({ hasText: "unsupported" }).first()).toBeVisible();
  const first = page.getByTestId("hr-proposal").first();
  await expect(first.getByTestId("hr-economics")).toContainText("Illustrative gross $336.00");
  await expect(first.getByTestId("hr-comparison")).toHaveAttribute("data-verified", "false");
  await expect(first).not.toContainText("Verified saving");
});

test("[#254 RD-06] a stale response cannot replace the current selection", async ({ page }) => {
  await page.route("**/api/hunter/research", async (route) => {
    const body = route.request().postDataJSON() as { name: string };
    if (body.name === "Alpha Kitchen") await new Promise((r) => setTimeout(r, 800));
    await route.continue();
  });
  await page.goto("/studio/hunter");
  await fill(page, "Alpha Kitchen");
  await page.getByTestId("hr-run").click();
  await page.getByTestId("hr-name").fill("Beta Kitchen");
  await page.getByTestId("hr-run").click();
  await expect(page.getByTestId("hr-resolved")).toContainText("Beta Kitchen");
  await page.waitForTimeout(1200);
  await expect(page.getByTestId("hr-resolved")).toContainText("Beta Kitchen");
});

test("[#254 RD-07] research and rerun write nothing to Drop storage", async ({ page }) => {
  await page.goto("/studio/hunter");
  await page.evaluate(() => localStorage.clear());
  await fill(page, "Fixture Kitchen");
  await page.getByTestId("hr-run").click();
  await expect(page.getByTestId("hr-report")).toBeVisible();
  await page.getByTestId("hr-run").click();
  await expect(page.getByTestId("hr-report")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("hellodrop.drops.v1"))).toBeNull();
});
