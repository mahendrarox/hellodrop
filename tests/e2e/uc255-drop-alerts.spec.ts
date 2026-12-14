/** Issue #255 — Get Drop Alerts header + Never miss a Drop panel + Terms/Privacy. */
import { test, expect } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const FILE = join(tmpdir(), "hellodrop-alerts.jsonl");
const stored = () => (existsSync(FILE) ? readFileSync(FILE, "utf8") : "");
const REFUSAL_PHONE = "Refused: enter a valid 10-digit US mobile number.";
const REFUSAL_CONSENT = "Refused: check the box to agree to receive Drop Alerts texts.";

test("[#255 RD-01] header shows Get Drop Alerts; panel has area, mobile, unchecked consent, Terms/Privacy, no overflow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByRole("banner").getByRole("link", { name: "Get Drop Alerts", exact: true })).toBeVisible();
  await expect(page.getByRole("banner").getByText("Release calendar")).toHaveCount(0);
  const panel = page.getByTestId("drop-alerts");
  await expect(panel.getByRole("heading", { name: "Never miss a Drop" })).toBeVisible();
  await expect(panel.getByLabel("Area")).toHaveValue("Frisco");
  await expect(panel.locator("option")).toHaveText(["Prosper", "Frisco"]);
  await expect(panel.getByLabel("Mobile number")).toBeVisible();
  await expect(panel.getByRole("checkbox")).not.toBeChecked();
  await expect(panel.getByRole("link", { name: "Terms" })).toHaveAttribute("href", "/terms");
  await expect(panel.getByRole("link", { name: "Privacy" })).toHaveAttribute("href", "/privacy");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test("[#255 RD-02] valid signup persists via API and confirms; invalid phone / no consent refused, nothing persisted", async ({ page }, info) => {
  const PHONE = info.project.name.startsWith("mobile") ? "2145550123" : "2145550124"; // distinct per project: both run in parallel
  await page.goto("/");
  const panel = page.getByTestId("drop-alerts");
  await panel.getByLabel("Mobile number").fill("12345");
  await panel.getByRole("checkbox").check();
  await panel.getByRole("button", { name: "Get Drop Alerts" }).click();
  await expect(panel.getByTestId("alerts-error")).toHaveText(REFUSAL_PHONE);
  await expect(panel.getByTestId("alerts-confirmed")).toHaveCount(0);
  await panel.getByLabel("Mobile number").fill(PHONE);
  await panel.getByRole("checkbox").uncheck();
  await panel.getByRole("button", { name: "Get Drop Alerts" }).click();
  await expect(panel.getByTestId("alerts-error")).toHaveText(REFUSAL_CONSENT);
  expect(stored()).not.toContain(PHONE);
  const bad = await page.request.post("/api/alerts", { data: { phone: PHONE, area: "Frisco", consent: false } });
  expect(bad.status()).toBe(400);
  expect(stored()).not.toContain(PHONE);
  await panel.getByRole("checkbox").check();
  await panel.getByRole("button", { name: "Get Drop Alerts" }).click();
  await expect(panel.getByTestId("alerts-confirmed")).toBeVisible();
  expect(stored()).toContain(PHONE);
  await panel.getByRole("button", { name: "Opt out" }).click();
  await expect(panel.getByTestId("alerts-optedout")).toBeVisible();
  expect(stored()).not.toContain(PHONE);
});

test("[#255 RD-03] Terms and Privacy render and are linked from panel and footer", async ({ page }) => {
  for (const [path, name] of [["/terms", "Terms"], ["/privacy", "Privacy"]]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
    expect((await page.locator("article").innerText()).length).toBeGreaterThan(200);
  }
  await page.goto("/");
  for (const scope of [page.getByTestId("drop-alerts"), page.locator("footer")]) {
    await expect(scope.getByRole("link", { name: "Terms" })).toHaveAttribute("href", "/terms");
    await expect(scope.getByRole("link", { name: "Privacy" })).toHaveAttribute("href", "/privacy");
  }
});
