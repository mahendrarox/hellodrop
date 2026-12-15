import { test, expect } from "@playwright/test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DropMedia } from "../../app/drop-media";
import { DROP1_VIDEO, DROP1_POSTER } from "../../lib/drops/drop1-media.server";
for (const width of [320,390,430]) {
  test(`[#288 RD-01] full-width portrait media slot at ${width}px without fake play control`, async ({ page }) => {
    await page.setViewportSize({width,height:844});
    await page.clock.setFixedTime(Date.parse("2026-12-17T12:00:00-06:00"));
    await page.goto("/");
    const slot=page.getByTestId("brand-slot"), card=page.getByTestId("featured");
    const b=(await slot.boundingBox())!, c=(await card.boundingBox())!;
    expect(Math.abs(b.width/b.height-0.8)).toBeLessThan(0.02);
    expect(c.width-b.width).toBeLessThanOrEqual(4);
    expect(await page.evaluate(() => document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(0);
    await expect(slot.getByText("Food video coming soon")).toBeVisible();
    await expect(slot.locator("video,button")).toHaveCount(0);
  });
}
test("[#288 RD-03] configured player markup has approved poster, inline muted looping and explicit controls", async ({ page }) => {
  // Static markup only; no unrelated restaurant footage is published.
  await page.setContent(renderToStaticMarkup(createElement(DropMedia,{media:{src:DROP1_VIDEO,poster:DROP1_POSTER}})));
  const v=page.locator("video");
  await expect(v).toHaveAttribute("src",DROP1_VIDEO);
  await expect(v).toHaveAttribute("poster",DROP1_POSTER);
  await expect(v).toHaveJSProperty("muted",true);
  await expect(v).toHaveJSProperty("loop",true);
  await expect(v).toHaveJSProperty("playsInline",true);
  await expect(page.getByRole("button",{name:"Play food video"})).toBeVisible();
  await expect(page.getByRole("button",{name:"Unmute food video"})).toBeVisible();
});
