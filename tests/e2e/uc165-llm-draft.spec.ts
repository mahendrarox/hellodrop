/** Issue #117 (H11) - LLM drafts in the Drops screen (UC-165-168). Tests carry [#117 RD-NN]. */
import { test, expect, type Page } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/drops");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
});

async function ask(page: Page, text: string) {
  await page.getByTestId("llm-instruction").fill(text);
  await page.getByTestId("llm-create").click();
}

test("[#117 RD-05] [#117 RD-04] a dish with no approved video shows the notice before any reload; one with a video shows no notice", async ({ page }) => {
  await ask(page, "Mandi drop on 2026-12-12");
  await expect(page.getByTestId("drop-card")).toHaveCount(1);
  await expect(page.getByTestId("llm-notice")).toHaveText("Video needed — no approved video for this dish.");
  await expect(page.getByTestId("hero-media")).toHaveCount(0);
  await ask(page, "Haleem drop on 2026-12-12");
  await expect(page.getByTestId("drop-card")).toHaveCount(2);
  await expect(page.getByTestId("llm-notice")).toHaveCount(0);
  await expect(page.getByTestId("hero").first().locator("video")).toHaveAttribute("src", "/approved/haleem.mp4");
});

test("[#117 RD-06] [#117 RD-07] drafts stay unpublished and a second draft never overwrites the first, after reload", async ({ page }) => {
  await ask(page, "Haleem drop on 2026-12-12");
  await expect(page.getByTestId("drop-card")).toHaveCount(1);
  await ask(page, "Mandi drop on 2026-12-13");
  await expect(page.getByTestId("drop-card")).toHaveCount(2);
  await page.reload();
  await expect(page.getByTestId("drop-card")).toHaveCount(2);
  await expect(page.getByTestId("drop-card").filter({ hasText: "Haleem" })).toContainText("Unpublished draft");
  await expect(page.getByTestId("drop-card").filter({ hasText: "Mandi" })).toContainText("Unpublished draft");
});

test("[#117 RD-08] two tabs creating LLM drafts at once lose neither", async ({ page, context }) => {
  const other = await context.newPage();
  await other.goto("/drops");
  await Promise.all([ask(page, "Haleem drop on 2026-12-12"), ask(other, "Mandi drop on 2026-12-13")]);
  await expect(page.getByTestId("drop-card")).toHaveCount(2);
  await page.reload();
  await expect(page.getByTestId("drop-card")).toHaveCount(2);
  await expect(page.getByTestId("drop-card").filter({ hasText: "Haleem" })).toHaveCount(1);
  await expect(page.getByTestId("drop-card").filter({ hasText: "Mandi" })).toHaveCount(1);
});

test("[#117 RD-09] an LLM failure shows the error before any reload and creates no draft", async ({ page }) => {
  await page.goto("/drops?llm=fail");
  await ask(page, "Haleem drop");
  await expect(page.getByTestId("llm-notice")).toHaveText("Draft not created — the AI service is unavailable. Try again.");
  await expect(page.getByTestId("drop-card")).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("drop-card")).toHaveCount(0);
});

test("[#117 RD-10] a single-serving instruction is refused with the notice before any reload", async ({ page }) => {
  await ask(page, "A single-serving Haleem drop");
  await expect(page.getByTestId("llm-notice")).toHaveText("Draft not created — a Drop must serve 2 or more people.");
  await expect(page.getByTestId("drop-card")).toHaveCount(0);
});

test("[#117 RD-01] [#117 RD-11] a day without times creates a date-only draft that cannot be confirmed", async ({ page }) => {
  await ask(page, "Haleem drop on 2026-12-12");
  await expect(page.getByTestId("drop-card")).toHaveCount(1);
  await expect(page.getByTestId("e-pickup-date")).toHaveValue("2026-12-12");
  await expect(page.getByTestId("e-pickup-start")).toHaveValue("");
  // supply everything a human must add except the times, so the date-only window is the only thing in the way
  await page.getByTestId("e-portion").fill("1 tray");
  await page.getByTestId("e-qty").fill("10");
  await expect(page.getByTestId("queue-state")).toHaveAttribute("data-pending", "0");
  await page.getByTestId("confirm").click();
  await expect(page.getByTestId("conflict-notice")).toBeVisible();
  await expect(page.getByTestId("confirmation-state")).toHaveText("Not yet confirmed by restaurant");
});
