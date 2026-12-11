/** Issue #147 - Marshall M1 publish gates, rendered proofs. Tests carry [#147 RD-NN]. */
import { test, expect, type Page } from "@playwright/test";

async function newDraft(page: Page) {
  await page.getByTestId("f-restaurant").fill("Fuzzy's Taco Shop");
  await page.getByTestId("f-dish").fill("Taco Box");
  await page.getByTestId("f-description").fill("Tacos");
  await page.getByTestId("f-portion").fill("12 tacos");
  await page.getByTestId("f-serves").selectOption("4");
  await page.getByTestId("f-price").fill("24.00");
  await page.getByTestId("f-regular").fill("30.00");
  await page.getByTestId("f-qty").fill("20");
  await page.getByTestId("save-draft").click();
  await expect(page.getByTestId("drop-review")).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.goto("/drops");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await newDraft(page);
});

test("[#147 RD-06] a confirmed draft shows Confirmed — awaiting operator authorization", async ({ page }) => {
  await page.getByTestId("confirm").click();
  await expect(page.getByTestId("confirmation-state")).toHaveText("Confirmed — awaiting operator authorization");
});

test("[#147 RD-09] publish before confirmation is blocked with the reason shown", async ({ page }) => {
  await page.getByTestId("submit-review").click();
  await page.getByTestId("publish").click();
  await expect(page.getByTestId("publish-status")).toHaveText("Cannot publish: awaiting restaurant confirmation.");
});

test("[#147 RD-10] publish before authorization is blocked with its own reason", async ({ page }) => {
  await page.getByTestId("confirm").click();
  await expect(page.getByTestId("confirmation-state")).toContainText("awaiting operator authorization");
  await page.getByTestId("publish").click();
  await expect(page.getByTestId("publish-status")).toHaveText("Cannot publish: awaiting operator authorization.");
});

test("[#147 RD-16] a rejected draft shows rejected and cannot publish", async ({ page }) => {
  await page.getByTestId("decline-reason").fill("Wrong price");
  await page.getByTestId("decline").click();
  await expect(page.getByTestId("confirmation-state")).toHaveText("Rejected — returned for correction");
  await page.getByTestId("publish").click();
  await expect(page.getByTestId("publish-status")).toHaveText("Cannot publish: this Drop was rejected.");
});
