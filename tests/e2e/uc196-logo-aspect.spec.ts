/** Issue #196 - header logo restored to the original lockup aspect ratio. Tests carry [#196 RD-NN]. */
import { test, expect } from "@playwright/test";

test("[#196 RD-01] desktop header logo is 92x88 within 1px (size superseded by #200), ratio 1.05", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const b = (await page.getByTestId("logo-lockup").boundingBox())!;
  expect(Math.abs(b.width - 92.4)).toBeLessThanOrEqual(1);
  expect(Math.abs(b.height - 88)).toBeLessThanOrEqual(1);
  expect(Math.abs(b.width / b.height - 1.05)).toBeLessThanOrEqual(0.02);
});

test("[#196 RD-02] mobile 390px header logo is 76x72 within 1px (size superseded by #200) and does not overlap nav", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/");
  const b = (await page.getByTestId("logo-lockup").boundingBox())!;
  expect(Math.abs(b.width - 75.6)).toBeLessThanOrEqual(1);
  expect(Math.abs(b.height - 72)).toBeLessThanOrEqual(1);
  expect(Math.abs(b.width / b.height - 1.05)).toBeLessThanOrEqual(0.02);
  for (const a of await page.getByRole("banner").getByRole("navigation").getByRole("link").all()) {
    const n = await a.boundingBox();
    if (!n) continue;
    const overlap = b.x < n.x + n.width && n.x < b.x + b.width && b.y < n.y + n.height && n.y < b.y + b.height;
    expect(overlap).toBe(false);
  }
});

test("[#196 RD-03] logo viewBox ratio is 1.05 and preserveAspectRatio is xMidYMid meet", async ({ page }) => {
  await page.goto("/");
  const svg = page.getByTestId("logo-lockup");
  const vb = ((await svg.getAttribute("viewBox")) ?? "").split(/\s+/).map(Number);
  expect(Math.abs(vb[2] / vb[3] - 1.05)).toBeLessThanOrEqual(0.01);
  await expect(svg).toHaveAttribute("preserveAspectRatio", "xMidYMid meet");
});

test("[#196 RD-04] logo has no textLength or lengthAdjust attribute", async ({ page }) => {
  await page.goto("/");
  const svg = page.getByTestId("logo-lockup");
  await expect(svg.locator("[textLength], [lengthAdjust]")).toHaveCount(0);
});

test("[#196 RD-05] logo background is transparent, bubble is #F93A25, hello and DROP are white", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("logo-lockup")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(page.getByTestId("logo-bubble")).toHaveAttribute("fill", "#F93A25");
  await expect(page.getByTestId("logo-bubble")).toHaveCSS("fill", "rgb(249, 58, 37)");
  for (const id of ["logo-hello", "logo-d", "logo-r", "logo-o", "logo-p"]) {
    await expect(page.getByTestId(id)).toBeVisible();
    await expect(page.getByTestId(id)).toHaveCSS("fill", "rgb(255, 255, 255)");
  }
});

test("[#196 RD-06] hero, Drop #1 card, nav labels and footer promise keep exact copy", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("h1")).toHaveText("Great food. Limited drops. Gone fast.");
  await expect(page.getByText("Regular Taco Family Meal").first()).toBeVisible();
  await expect(page.getByTestId("footer-promise")).toHaveText("Limited quantities. Prepaid orders. Fresh pickup.");
  const labels = await page.getByRole("banner").getByRole("navigation").getByRole("link").allInnerTexts();
  expect(labels.map((t) => t.trim())).toEqual(["How Drops Work", "For restaurants", "Release calendar"]);
});
