/** Issue #255 - Get Drop Alerts header + Never miss a Drop panel + Terms/Privacy. */
import { test, expect } from "@playwright/test";

const count = async (request: import("@playwright/test").APIRequestContext) => (await (await request.get("/api/alerts")).json()).count as number;
const PHONE_REFUSAL = "Enter a valid 10-digit US mobile number.";
const CONSENT_REFUSAL = "Please check the box to agree to receive Drop alert texts.";

test("[#255 RD-01] header shows Get Drop Alerts; panel has area, mobile, unchecked consent, Terms/Privacy at 390 with no overflow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/");
  await expect(page.getByRole("banner").getByRole("link", { name: "Get Drop Alerts", exact: true })).toBeVisible();
  await expect(page.getByRole("banner").getByText("Release calendar")).toHaveCount(0);
  const panel = page.getByTestId("alerts-panel");
  await expect(panel.getByRole("heading", { name: "Never miss a Drop" })).toBeVisible();
  await expect(panel.getByTestId("alerts-area")).toContainText("Prosper, TX");
  await panel.getByRole("button", { name: "Change" }).click();
  await expect(panel.locator("select[name=area] option")).toHaveText(["Prosper", "Frisco"]);
  await expect(panel.locator("input[name=phone]")).toBeVisible();
  await expect(panel.locator("input[name=consent]")).not.toBeChecked();
  await expect(panel.getByRole("link", { name: "Terms" })).toHaveAttribute("href", "/terms");
  await expect(panel.getByRole("link", { name: "Privacy Policy" })).toHaveAttribute("href", "/privacy");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test("[#255 RD-02] valid signup persists via API and shows confirmed state", async ({ page, request }) => {
  await page.goto("/");
  const before = await count(request);
  const panel = page.getByTestId("alerts-panel");
  await panel.getByRole("button", { name: "Change" }).click();
  await panel.locator("select[name=area]").selectOption("Prosper");
  await panel.locator("input[name=phone]").fill("(214) 555-0142");
  await panel.locator("input[name=consent]").check();
  await expect(page.getByTestId("alerts-confirmed")).toHaveCount(0);
  await panel.getByRole("button", { name: "Get Free Drop Alerts" }).click();
  await expect(page.getByTestId("alerts-confirmed")).toContainText("You're on the list");
  expect(await count(request)).toBe(before + 1);
});

test("[#255 RD-02] invalid phone or unchecked consent is refused with exact notice and nothing persisted", async ({ page, request }) => {
  await page.goto("/");
  const before = await count(request);
  const panel = page.getByTestId("alerts-panel");
  await panel.locator("input[name=phone]").fill("12345");
  await panel.locator("input[name=consent]").check();
  await panel.getByRole("button", { name: "Get Free Drop Alerts" }).click();
  await expect(page.getByTestId("alerts-error")).toHaveText(PHONE_REFUSAL);
  await panel.locator("input[name=phone]").fill("2145550142");
  await panel.locator("input[name=consent]").uncheck();
  await panel.getByRole("button", { name: "Get Free Drop Alerts" }).click();
  await expect(page.getByTestId("alerts-error")).toHaveText(CONSENT_REFUSAL);
  await expect(page.getByTestId("alerts-confirmed")).toHaveCount(0);
  const direct = await request.post("/api/alerts", { data: { area: "Frisco", phone: "2145550142", consent: false } });
  expect(direct.status()).toBe(400);
  expect((await direct.json()).error).toBe(CONSENT_REFUSAL);
  expect(await count(request)).toBe(before);
});

test("[#255 RD-03] Terms and Privacy pages render and are linked from panel and footer", async ({ page }) => {
  await page.goto("/");
  const footer = page.getByRole("contentinfo");
  await expect(footer.getByRole("link", { name: "Terms" })).toHaveAttribute("href", "/terms");
  await expect(footer.getByRole("link", { name: "Privacy" })).toHaveAttribute("href", "/privacy");
  await expect(page.getByTestId("alerts-panel").getByRole("link", { name: "Terms" })).toBeVisible();
  await expect(page.getByTestId("alerts-panel").getByRole("link", { name: "Privacy Policy" })).toBeVisible();
  await page.goto("/terms");
  await expect(page.getByRole("heading", { level: 1, name: "Terms of Use" })).toBeVisible();
  await page.goto("/privacy");
  await expect(page.getByRole("heading", { level: 1, name: "Privacy Policy" })).toBeVisible();
});
