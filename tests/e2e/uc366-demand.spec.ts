import { test, expect } from "@playwright/test";
import { PNG } from "pngjs";
import { readFileSync } from "node:fs";
import { origin } from "./fixtures/instants";
test.setTimeout(60000);
test("[#366 RD-01] [#366 RD-02] [#366 RD-03] T-113 T-114 T-115 T-116 paid sell-out, YES, save PNG, reload and refund", async ({
  page,
}) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "canShare", { value: () => false }));
  await page.goto(origin(4) + "/creator-preview");
  await page.getByText("Test a sold-out card").click();
  const click = async (name: string) => page.getByRole("button", { name }).click({ timeout: 20000 });
  const save = page.getByRole("link", { name: "Save PNG" });
  await click("Simulate 24 paid trays");
  await expect(page.getByText("24 of 25 sold")).toBeVisible();
  await expect(save).toHaveCount(0);
  await click("Sell last tray");
  await expect(save).toBeVisible();
  await expect(page.getByText("Share card")).toHaveCount(0);
  const title = await page.locator("h2").innerText();
  expect(title).toMatch(/^Sold out in /);
  await click("Tell me next time");
  await expect(page.getByText(/One reply pending/)).toBeVisible();
  await expect(page.locator("dd").last()).toHaveText("0");
  await click("Simulate YES");
  await expect(page.getByRole("img", { name: /Demo.*Spice Table.*25 of 25 sold.*1 asked/ })).toBeVisible();
  const download = page.waitForEvent("download");
  await save.click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("HelloDrop-Sold-Out-Demo.png");
  const png = PNG.sync.read(readFileSync(await file.path()));
  expect([png.width, png.height]).toEqual([1080, 1920]);
  await page.reload();
  await expect(save).toBeVisible({ timeout: 20000 });
  await expect(page.locator("dd").last()).toHaveText("1");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await click("Refund last tray");
  await expect(page.getByText("Reopened · card paused")).toBeVisible();
  await expect(save).toHaveCount(0);
  await click("Sell last tray");
  await expect(page.locator("h2")).toHaveText(title);
});
test("[#366 RD-03] T-117 share only the watermarked image on user action, preserve save on failure", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "canShare", { value: () => true });
    Object.defineProperty(navigator, "share", {
      value: async (data: ShareData) => {
        document.body.dataset.shared = JSON.stringify([
          Object.keys(data),
          data.files?.length,
          data.files?.[0].name,
          data.files?.[0].type,
        ]);
        if (!document.body.dataset.cancelled) {
          document.body.dataset.cancelled = "true";
          throw new DOMException("Cancelled", "AbortError");
        }
        throw new Error("Simulated unavailability");
      },
    });
  });
  await page.goto(origin(4) + "/rehearsal/demand");
  await page.getByText("Simulate 24 paid trays").click({ timeout: 20000 });
  await page.getByText("Sell last tray").click();
  const share = page.getByText("Share card");
  await expect(share).toBeVisible();
  expect(await page.locator("body").getAttribute("data-shared")).toBeNull();
  await share.click();
  await expect(page.locator("body")).toHaveAttribute(
    "data-shared",
    JSON.stringify([["files"], 1, "HelloDrop-Sold-Out-Demo.png", "image/png"]),
  );
  await expect(page.locator("body")).toHaveAttribute("data-cancelled", "true");
  await expect(page.getByText(/Save the PNG instead/)).toHaveCount(0);
  await expect(page.getByText("Save PNG")).toBeVisible();
  await share.click();
  await expect(page.getByText(/Save the PNG instead/)).toBeVisible();
  await expect(page.getByText("Save PNG")).toBeVisible();
});
