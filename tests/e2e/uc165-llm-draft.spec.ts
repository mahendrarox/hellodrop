/** Issue #121 - LLM draft from an instruction (UC-165-168). Tests carry [#121 RD-NN]. */
import { test, expect, type Page } from "@playwright/test";

const KEY = "hellodrop.drops.v1";
const stored = (page: Page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || "[]") as Record<string, unknown>[], KEY);
async function create(page: Page, instruction: string) {
  await page.getByTestId("llm-instruction").fill(instruction);
  await page.getByTestId("llm-create").click();
}
async function settled(page: Page) { await expect(page.getByTestId("queue-state")).toHaveAttribute("data-pending", "0"); }

test.beforeEach(async ({ page }) => {
  await page.goto("/drops");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
});

test("[#121 RD-01] [#121 RD-06] an instruction with a dish and a day creates an unpublished date-only draft", async ({ page }) => {
  await create(page, "Haleem on Friday");
  await expect(page.getByTestId("drop-card")).toHaveCount(1);
  await expect(page.getByTestId("drop-card")).toContainText("Haleem");
  await expect(page.getByTestId("drop-card")).toContainText("Unpublished draft");
  const [d] = await stored(page);
  expect(d.dishName).toBe("Haleem");
  expect(String(d.pickupDate)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect([d.pickupStart, d.pickupEnd]).toEqual(["", ""]);
  expect(d.status).toBe("draft");
  expect(d.published).toBe(false);
  expect(d.restaurantConfirmed).toBe(false);
});

test("[#121 RD-02] [#121 RD-03] [#121 RD-04] the draft carries the approved price, its own description and offer copy, and the approved video", async ({ page }) => {
  await create(page, "Haleem and Lobster");
  await expect(page.getByTestId("drop-card")).toHaveCount(1);
  await expect(page.getByTestId("drop-review").getByTestId("price-selling")).toHaveText("Drop price $12.00");
  await expect(page.getByTestId("review-description")).toHaveText("Slow-cooked Haleem.");
  await expect(page.getByTestId("review-offer-copy")).toHaveText("Order Haleem for pickup.");
  await expect(page.getByTestId("drop-review").getByTestId("hero-media")).toHaveAttribute("src", "/approved-video/haleem.webm");
  const [d] = await stored(page);
  expect(d.dishName).toBe("Haleem");
  expect(d.mediaUrl).toBe("approved-video:haleem");
});

test("[#121 RD-02] [#121 RD-04] the approved video loads its metadata in the browser, and the identifier stays in storage", async ({ page }) => {
  await create(page, "Haleem");
  const video = page.getByTestId("drop-review").getByTestId("hero-media");
  await expect(video).toHaveCount(1);
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState >= 1 && !v.error && v.currentSrc.endsWith("/approved-video/haleem.webm"))).toBe(true);
  expect((await stored(page))[0].mediaUrl).toBe("approved-video:haleem");
});

test("[#121 RD-02] an unset price shows an unset-price label, never $0.00, on the card, review and customer page", async ({ page }) => {
  await create(page, "Naan");
  await expect(page.getByTestId("drop-card")).toHaveCount(1);
  const [d] = await stored(page);
  expect([d.dishName, d.priceCents]).toEqual(["Naan", 0]);
  for (const scope of [page.getByTestId("drop-card"), page.getByTestId("drop-review")]) {
    await expect(scope.getByTestId("price-selling")).toHaveText("Drop price not set");
    await expect(scope.getByTestId("price-regular")).toHaveText("Regular menu price not set");
    await expect(scope).not.toContainText("$0.00");
  }
  await page.getByTestId("open-customer").click();
  await expect(page.getByTestId("price-selling")).toHaveText("Drop price not set");
  await expect(page.getByTestId("customer-page")).not.toContainText("$0.00");
});

test("[#121 RD-05] no approved video: no video and the visible notice, before any reload", async ({ page }) => {
  await create(page, "Naan");
  await expect(page.getByTestId("llm-notice")).toHaveText("Video needed — no approved video for this dish.");
  const [d] = await stored(page);
  expect([d.dishName, d.mediaUrl, d.mediaKind]).toEqual(["Naan", "", ""]);
  await expect(page.getByTestId("hero-media")).toHaveCount(0);
  await expect(page.getByTestId("drop-card")).toHaveCount(1);
});

test("[#121 RD-07] a second draft is stored beside an existing one, which is unchanged after reload", async ({ page }) => {
  await create(page, "Haleem");
  await expect(page.getByTestId("drop-card")).toHaveCount(1);
  const [first] = await stored(page);
  await create(page, "Mandi");
  await expect(page.getByTestId("drop-card")).toHaveCount(2);
  await page.reload();
  const all = await stored(page);
  expect(all).toHaveLength(2);
  expect(all.find((d) => d.id === first.id)).toEqual(first);
});

test("[#121 RD-08] two tabs creating drafts concurrently lose neither", async ({ page, context }) => {
  const other = await context.newPage();
  await other.goto("/drops");
  await Promise.all([create(page, "Haleem"), create(other, "Mandi")]);
  await expect.poll(async () => (await stored(page)).map((d) => d.dishName).sort()).toEqual(["Haleem", "Mandi"]);
  const ids = (await stored(page)).map((d) => d.id);
  expect(new Set(ids).size).toBe(2);
});

test("[#121 RD-09] an LLM failure shows the exact error before any reload and creates nothing", async ({ page }) => {
  await page.evaluate(() => localStorage.setItem("hellodrop.llm.fail", "1"));
  await create(page, "Haleem");
  await expect(page.getByTestId("llm-notice")).toHaveText("Draft not created — the AI service is unavailable. Try again.");
  await expect(page.getByTestId("drop-card")).toHaveCount(0);
  expect(await stored(page)).toEqual([]);
});

test("[#121 RD-10] a single-serving or serves-0 instruction is refused with the exact notice before any reload", async ({ page }) => {
  for (const ins of ["A single-serving Haleem", "Haleem serves 0", "Haleem serves zero"]) {
    await create(page, ins);
    await expect(page.getByTestId("llm-notice")).toHaveText("Draft not created — a Drop must serve 2 or more people.");
    await expect(page.getByTestId("drop-card")).toHaveCount(0);
    expect(await stored(page)).toEqual([]);
  }
});

test("[#121 RD-11] a date-only draft is refused at confirm with the exact notice; the stored flag and revision do not change", async ({ page }) => {
  await create(page, "Haleem on Friday");
  await expect(page.getByTestId("drop-card")).toHaveCount(1);
  await page.getByTestId("e-qty").fill("5");
  await settled(page);
  await expect.poll(async () => (await stored(page))[0].maxQty).toBe(5);
  const before = (await stored(page))[0];
  expect([before.portion, before.maxQty, before.restaurantConfirmed]).toEqual(["Haleem", 5, false]);
  await page.getByTestId("confirm").click();
  await expect(page.getByTestId("conflict-notice")).toHaveText("Fix the price, quantity and timing fields before confirming.");
  await settled(page);
  const after = (await stored(page))[0];
  expect(after.restaurantConfirmed).toBe(false);
  expect(after.rev).toBe(before.rev);
  await expect(page.getByTestId("confirmation-state")).toHaveText("Not yet confirmed by restaurant");
});
