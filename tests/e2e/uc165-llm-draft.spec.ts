/** Issue #115 - LLM draft through the UI (UC-165-168). Tests carry [#115 RD-NN]. */
import { test, expect, type Page } from "@playwright/test";

const approved = [{ restaurant: "Spice House", menu: [
  { dish: "Haleem", priceCents: 1200, videoUrl: "https://v.example/haleem.mp4" },
  { dish: "Naan", priceCents: 300 },
] }];

async function open(page: Page) {
  await page.goto("/drops");
  await page.evaluate((a) => { localStorage.clear(); localStorage.setItem("hellodrop.approved-info.v1", JSON.stringify(a)); }, approved);
  await page.reload();
}
async function ask(page: Page, text: string) {
  await page.getByTestId("llm-instruction").fill(text);
  await page.getByTestId("llm-create").click();
}
const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("hellodrop.drops.v1") || "[]"));

test("[#115 RD-01] [#115 RD-02] [#115 RD-04] [#115 RD-06] an instruction creates an unpublished draft with the approved dish, price, video and day", async ({ page }) => {
  await open(page);
  await ask(page, "Haleem drop on 2026-12-20");
  await expect(page.getByTestId("drop-card")).toHaveCount(1);
  await expect(page.getByTestId("drop-card")).toContainText("Unpublished draft");
  await page.reload();
  const [d] = await stored(page);
  expect([d.dishName, d.priceCents, d.mediaUrl, d.status, d.pickupDate, d.pickupStart, d.pickupEnd]).toEqual(["Haleem", 1200, "https://v.example/haleem.mp4", "draft", "2026-12-20", "", ""]);
  await page.getByTestId("open-review").click();
  await expect(page.getByTestId("review-offer-copy")).toContainText("Haleem");
});

test("[#115 RD-05] a dish with no approved video shows the notice at once and carries no video", async ({ page }) => {
  await open(page);
  await ask(page, "Naan on 2026-12-20");
  await expect(page.getByTestId("llm-notice")).toHaveText("Video needed — no approved video for this dish.");
  const [d] = await stored(page);
  expect([d.mediaUrl, d.mediaKind]).toEqual(["", ""]);
});

test("[#115 RD-07] a second draft is stored beside the first, which is unchanged after reload", async ({ page }) => {
  await open(page);
  await ask(page, "Haleem 2026-12-20");
  await expect(page.getByTestId("drop-card")).toHaveCount(1);
  const [first] = await stored(page);
  await ask(page, "Naan 2026-12-21");
  await expect(page.getByTestId("drop-card")).toHaveCount(2);
  await page.reload();
  const all = await stored(page);
  expect(all).toHaveLength(2);
  expect(all.find((d: { id: string }) => d.id === first.id)).toEqual(first);
});

test("[#115 RD-08] two tabs creating drafts at once keep both, each with its own dish", async ({ page, context }) => {
  await open(page);
  const other = await context.newPage();
  await other.goto("/drops");
  await page.getByTestId("llm-instruction").fill("Haleem 2026-12-20");
  await other.getByTestId("llm-instruction").fill("Naan 2026-12-20");
  await Promise.all([page.getByTestId("llm-create").click(), other.getByTestId("llm-create").click()]);
  await expect.poll(async () => (await stored(page)).map((d: { dishName: string }) => d.dishName).sort()).toEqual(["Haleem", "Naan"]);
  expect(new Set((await stored(page)).map((d: { id: string }) => d.id)).size).toBe(2);
});

test("[#115 RD-09] an LLM failure shows the error at once and creates nothing", async ({ page }) => {
  await page.addInitScript(() => { (window as unknown as { __HELLODROP_LLM__: () => Promise<never> }).__HELLODROP_LLM__ = () => Promise.reject(new Error("down")); });
  await open(page);
  await ask(page, "Haleem 2026-12-20");
  await expect(page.getByTestId("llm-notice")).toHaveText("Draft not created — the AI service is unavailable. Try again.");
  await expect(page.getByTestId("drop-card")).toHaveCount(0);
  expect(await stored(page)).toEqual([]);
});

test("[#115 RD-10] a single-serving instruction is refused with the notice and nothing is stored", async ({ page }) => {
  await open(page);
  await ask(page, "Haleem, single-serving, 2026-12-20");
  await expect(page.getByTestId("llm-notice")).toHaveText("Draft not created — a Drop must serve 2 or more people.");
  expect(await stored(page)).toEqual([]);
});

test("[#115 RD-11] a date-only draft cannot be confirmed in the UI until times are added", async ({ page }) => {
  await open(page);
  await ask(page, "Haleem 2026-12-20");
  await page.getByTestId("open-review").click();
  // everything else is complete, so the date-only window is the one thing blocking confirmation
  await page.getByTestId("e-portion").fill("1 tray");
  await page.getByTestId("e-qty").fill("5");
  await expect(page.getByTestId("queue-state")).toHaveAttribute("data-pending", "0");
  await page.getByTestId("confirm").click();
  await expect(page.getByTestId("conflict-notice")).toBeVisible();
  await expect(page.getByTestId("confirmation-state")).not.toHaveText("Restaurant confirmed");
  expect((await stored(page))[0].restaurantConfirmed).toBe(false);
});
