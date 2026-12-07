/** Issue #125 (H11, UC-165-168) - LLM draft in the browser. Tests carry [#125 RD-NN]. */
import { test, expect, type Page } from "@playwright/test";

const KEY = "hellodrop.drops.v1";
type Rec = { id: string; dishName: string; portion: string; mediaUrl: string; mediaKind: string; priceCents: number; maxQty: number; rev: number; restaurantConfirmed: boolean; published: boolean; offerCopy: string; description: string; pickupDate: string; pickupStart: string; pickupEnd: string };
const rawStore = (page: Page) => page.evaluate((k) => localStorage.getItem(k), KEY);
const stored = async (page: Page): Promise<Rec[]> => JSON.parse((await rawStore(page)) ?? "[]");
async function settled(page: Page) { await expect(page.getByTestId("queue-state")).toHaveAttribute("data-pending", "0"); }
async function create(page: Page, instruction: string) {
  await page.getByTestId("llm-instruction").fill(instruction);
  await page.getByTestId("llm-create").click();
}

test.beforeEach(async ({ page }) => {
  await page.goto("/drops");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
});

test("[#125 RD-01] an instruction creates a draft with the dish and the day, date-only", async ({ page }) => {
  await create(page, "Make Haleem for Friday");
  await expect(page.getByTestId("drop-card")).toHaveCount(1);
  const [d] = await stored(page);
  expect(d.dishName).toBe("Haleem");
  expect(d.pickupDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect([d.pickupStart, d.pickupEnd]).toEqual(["", ""]);
});

test("[#125 RD-01] an off-menu instruction is refused with the exact notice and storage is unchanged", async ({ page }) => {
  for (const ins of ["Make Lobster for Friday", "Haleem, not Mandi, not Naan, no Haleem"]) {
    const before = await rawStore(page);
    await create(page, ins);
    await expect(page.getByTestId("llm-notice")).toHaveText("Draft not created — no approved dish matches that instruction.");
    expect(await rawStore(page)).toBe(before);
  }
  await expect(page.getByTestId("drop-card")).toHaveCount(0);
});

test("[#125 RD-01] a negated dish is not drafted", async ({ page }) => {
  await create(page, "Haleem, not Mandi, on Friday");
  await expect(page.getByTestId("drop-card")).toHaveCount(1);
  expect((await stored(page)).map((d) => d.dishName)).toEqual(["Haleem"]);
});

test("[#125 RD-02] [#125 RD-03] Naan has no approved price: every surface shows the unset label, never $0.00, and the copy is exact", async ({ page }) => {
  await create(page, "Naan on Friday");
  await expect(page.getByTestId("drop-card")).toHaveCount(1);
  const [d] = await stored(page);
  expect(d.priceCents).toBe(0);
  const card = page.getByTestId("drop-card");
  await expect(card.getByTestId("price-selling")).toHaveText("Drop price not set");
  await expect(card.getByTestId("price-regular")).toHaveText("Regular menu price not set");
  await expect(card).not.toContainText("$0.00");
  await page.getByTestId("open-review").click();
  const review = page.getByTestId("drop-review");
  await expect(review.getByTestId("price-selling")).toHaveText("Drop price not set");
  await expect(review.getByTestId("price-regular")).toHaveText("Regular menu price not set");
  await expect(review).not.toContainText("$0.00");
  await expect(page.getByTestId("review-description")).toHaveText("Naan bread.");
  await expect(page.getByTestId("review-offer-copy")).toHaveText("Order Naan for pickup.");
  await page.getByTestId("open-customer").click();
  await expect(page.getByTestId("price-selling")).toHaveText("Drop price not set");
  await expect(page.getByTestId("price-regular")).toHaveText("Regular menu price not set");
  await expect(page.getByTestId("customer-page")).not.toContainText("$0.00");
  await expect(page.getByTestId("customer-offer-copy")).toHaveText("Order Naan for pickup.");
});

test("[#125 RD-03] changing the selling price shows the new price after reload, and the stored copy carries no price", async ({ page }) => {
  await create(page, "Haleem on Friday");
  await expect(page.getByTestId("drop-card")).toHaveCount(1);
  await page.getByTestId("open-review").click();
  await expect(page.getByTestId("drop-review").getByTestId("price-selling")).toHaveText("Drop price $12.00");
  await page.getByTestId("e-qty").fill("10");
  await settled(page);
  await page.getByTestId("e-price").fill("9");
  await settled(page);
  await expect.poll(async () => (await stored(page))[0].priceCents).toBe(900);
  await page.reload();
  await page.getByTestId("open-review").click();
  await expect(page.getByTestId("drop-review").getByTestId("price-selling")).toHaveText("Drop price $9.00");
  await expect(page.getByTestId("review-offer-copy")).toHaveText("Order Haleem for pickup.");
  expect((await stored(page))[0].offerCopy).not.toMatch(/\$|\d/);
});

test("[#125 RD-02] [#125 RD-04] the approved video is stored as its identifier and renders from a playable asset", async ({ page }) => {
  await create(page, "Haleem on Friday");
  await expect(page.getByTestId("drop-card")).toHaveCount(1);
  const [d] = await stored(page);
  expect([d.mediaUrl, d.mediaKind]).toEqual(["approved-video:haleem", "video"]);
  const media = page.getByTestId("drop-card").getByTestId("hero-media");
  await expect(media).toHaveAttribute("src", "/approved-video/haleem.webm");
  await expect.poll(() => media.evaluate((v: HTMLVideoElement) => v.readyState >= 1 && v.duration > 0)).toBe(true);
});

test("[#125 RD-05] no approved video: no video and the visible notice, before any reload", async ({ page }) => {
  await create(page, "Mandi on Friday");
  await expect(page.getByTestId("llm-notice")).toHaveText("Video needed — no approved video for this dish.");
  await expect(page.getByTestId("drop-card")).toHaveCount(1);
  const [d] = await stored(page);
  expect([d.dishName, d.mediaUrl, d.mediaKind]).toEqual(["Mandi", "", ""]);
  await expect(page.getByTestId("hero-media")).toHaveCount(0);
});

test("[#125 RD-06] the draft is stored with published explicitly false", async ({ page }) => {
  await create(page, "Haleem on Friday");
  await expect(page.getByTestId("drop-card")).toHaveCount(1);
  const rec = JSON.parse((await rawStore(page))!)[0] as Record<string, unknown>;
  expect(Object.keys(rec)).toContain("published");
  expect(rec.published).toBe(false);
  expect(rec.restaurantConfirmed).toBe(false);
});

test("[#125 RD-07] a second draft is stored beside an existing one, which is byte-identical after reload", async ({ page }) => {
  await create(page, "Haleem on Friday");
  await expect(page.getByTestId("drop-card")).toHaveCount(1);
  const firstRaw = JSON.stringify(JSON.parse((await rawStore(page))!)[0]);
  await create(page, "Mandi on Friday");
  await expect(page.getByTestId("drop-card")).toHaveCount(2);
  await page.reload();
  const all = JSON.parse((await rawStore(page))!) as unknown[];
  expect(all).toHaveLength(2);
  expect(all.map((x) => JSON.stringify(x))).toContain(firstRaw);
});

test("[#125 RD-08] two tabs creating drafts concurrently lose neither", async ({ page, context }) => {
  const other = await context.newPage();
  await other.goto("/drops");
  await Promise.all([create(page, "Haleem on Friday"), create(other, "Mandi on Friday")]);
  await expect.poll(async () => (await stored(page)).map((d) => d.dishName).sort()).toEqual(["Haleem", "Mandi"]);
  expect(new Set((await stored(page)).map((d) => d.id)).size).toBe(2);
});

test("[#125 RD-09] an LLM failure shows the exact error before any reload and creates nothing", async ({ page }) => {
  await page.evaluate(() => localStorage.setItem("hellodrop.llm.fail", "1"));
  await create(page, "Haleem on Friday");
  await expect(page.getByTestId("llm-notice")).toHaveText("Draft not created — the AI service is unavailable. Try again.");
  await expect(page.getByTestId("drop-card")).toHaveCount(0);
  expect(await stored(page)).toEqual([]);
});

test("[#125 RD-10] below-floor and unreadable serving counts are refused with the exact notice before any reload", async ({ page }) => {
  for (const ins of ["A single-serving Haleem", "Haleem serves 0", "Haleem serves zero", "Haleem serves: 1"]) {
    const before = await rawStore(page);
    await create(page, ins);
    await expect(page.getByTestId("llm-notice")).toHaveText("Draft not created — a Drop must serve 2 or more people.");
    await expect(page.getByTestId("drop-card")).toHaveCount(0);
    expect(await rawStore(page)).toBe(before);
  }
});

test("[#125 RD-11] a date-only draft is refused at confirm with the exact notice; the stored flag and revision do not change", async ({ page }) => {
  await create(page, "Haleem on Friday");
  await expect(page.getByTestId("drop-card")).toHaveCount(1);
  await page.getByTestId("e-qty").fill("5");
  await settled(page);
  await expect.poll(async () => (await stored(page))[0].maxQty).toBe(5);
  const before = (await stored(page))[0];
  // the stored portion, quantity and initial confirmation flag are asserted together before the click
  expect({ portion: before.portion, maxQty: before.maxQty, restaurantConfirmed: before.restaurantConfirmed }).toEqual({ portion: "Haleem", maxQty: 5, restaurantConfirmed: false });
  await page.getByTestId("confirm").click();
  await expect(page.getByTestId("conflict-notice")).toHaveText("Fix the price, quantity and timing fields before confirming.");
  await settled(page);
  const after = (await stored(page))[0];
  expect(after.restaurantConfirmed).toBe(false);
  expect(after.rev).toBe(before.rev);
  await expect(page.getByTestId("confirmation-state")).toHaveText("Not yet confirmed by restaurant");
});

test("[#125 RD-08] without Web Locks both interfaces show the specific storage refusal the user sees, and nothing is stored", async ({ page }) => {
  const REFUSAL = "Refused: this browser cannot save safely across tabs (Web Locks unavailable)";
  await page.addInitScript(() => { Object.defineProperty(Navigator.prototype, "locks", { get: () => undefined, configurable: true }); });
  await page.reload();
  await create(page, "Haleem on Friday");
  await expect(page.getByTestId("llm-notice")).toHaveText(REFUSAL);
  await page.getByTestId("f-restaurant").fill("Spice House");
  await page.getByTestId("f-dish").fill("Biryani Feast");
  await page.getByTestId("f-description").fill("Family biryani");
  await page.getByTestId("f-portion").fill("2 lb rice");
  await page.getByTestId("f-serves").selectOption("4");
  await page.getByTestId("f-price").fill("24.00");
  await page.getByTestId("f-regular").fill("30.00");
  await page.getByTestId("f-qty").fill("20");
  await page.getByTestId("save-draft").click();
  await expect(page.getByTestId("save-error")).toHaveText(REFUSAL);
  expect(await stored(page)).toEqual([]);
});
