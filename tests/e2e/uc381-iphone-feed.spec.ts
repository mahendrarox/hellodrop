import { createHash } from "node:crypto";
import { expectOfficialLogo, officialSrc } from "./fixtures/official-logo";
import { expect, test, type Page } from "@playwright/test";

const active = (page: Page) => page.locator('[data-testid=p1a-slide][data-active=true]');
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const details = (page: Page) => page.getByRole("dialog", { name: "Drop details" });
const red = "rgb(229, 9, 20)";

test("[#381 RD-01] D-7 F-4 F-5 T-94 T-95 All is selected and the current cuisine is underlined before the first tap and after Pizza resets", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/prosper");
  const menu = page.getByTestId("p1a-menu");
  const all = button(page, "All");
  const hasUnderline = (name: string) => button(page, name).evaluate(el => {
    const line = getComputedStyle(el, "::after");
    return line.content !== "none" && line.display !== "none" &&
      parseFloat(line.height) > 0 && line.backgroundColor === "rgb(255, 255, 255)";
  });
  await expect(menu.getByRole("button")).toHaveText(["All", "Indian", "Pizza"]);
  await expect(all).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => hasUnderline("Indian")).toBe(true);
  expect(await hasUnderline("Pizza")).toBe(false);
  await expect(all).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId("p1a-slide")).toHaveCount(5);
  await button(page, "Pizza").click();
  await expect(button(page, "Pizza")).toHaveAttribute("aria-pressed", "true");
  expect(await hasUnderline("Pizza")).toBe(false);
  await expect(all).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("p1a-slide")).toHaveCount(1);
  await all.click();
  await expect(all).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => hasUnderline("Pizza")).toBe(true);
  expect(await hasUnderline("Indian")).toBe(false);
  await expect(page.getByTestId("p1a-slide")).toHaveCount(5);
  await expect(active(page).getByTestId("p1a-name")).toHaveText("Two Pies + Knots");
});

test("[#381 RD-01] D-7 F-4 T-95 All stays selected while arrows focus the current cuisine and swipes reveal it", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/prosper");
  const menu = page.getByTestId("p1a-menu");
  const all = button(page, "All");
  const current = menu.locator('[data-current="true"]');
  await expect(all).toHaveAttribute("aria-pressed", "true");
  await expect(active(page).getByTestId("p1a-name")).toHaveText("Biryani Family Tray");
  await page.keyboard.press("ArrowRight");
  await expect(active(page).getByTestId("p1a-name")).toHaveText("Goat Dum Biryani");
  await expect(current).toHaveText("Indian");
  await expect(current).toBeFocused();
  await expect(all).toHaveAttribute("aria-pressed", "true");

  // Force overflow in the existing multi-cuisine fixture even with narrow fonts.
  // Use swipes so automatic browser scrolling on focus cannot mask a regression.
  await page.goto("/?p1a=motion");
  await page.addStyleTag({ content: '[data-testid=p1a-menu] { max-width: 176px }' });
  await expect(menu.getByRole("button")).toHaveText(["All", "Tacos", "Indian", "Pizza", "Dim sum"]);
  await expect(button(page, "Dim sum")).not.toBeInViewport();
  for (let i = 0; i < 6; i++) {
    await page.mouse.move(285, 240);
    await page.mouse.down();
    await page.mouse.move(50, 240, { steps: 8 });
    await page.mouse.up();
  }
  await expect(current).toHaveText("Dim sum");
  await expect(current).toBeInViewport({ ratio: 0.98 });
  expect(await menu.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
  await expect(all).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("ArrowLeft");
  await expect(current).toHaveText("Pizza");
  await expect(current).toBeFocused();
  await expect(all).toHaveAttribute("aria-pressed", "true");
});

test("[#381 RD-02] D-14 D-38 T-3 T-104 enabled checkout controls use logo red, unavailable offers stay disabled", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/prosper");
  await expect(active(page).getByTestId("p1a-action")).toBeDisabled();
  await active(page).getByTestId("p1a-quiet").click();
  const invite = button(page, "Try test checkout");
  await expect(invite).toHaveCSS("background-color", red);
  await invite.click();
  const action = active(page).getByTestId("p1a-action");
  await expect(action).toHaveText("Claim for $32");
  await expect(action).toBeEnabled();
  await expect(action).toHaveCSS("background-color", red);
  await expect(action).toHaveCSS("color", "rgb(255, 255, 255)");
  await info.attach("prosper-reserve", { body: await page.screenshot(), contentType: "image/png" });
  await active(page).getByTestId("p1a-quiet").click();
  await expect(details(page).getByTestId("p1b-action")).toHaveText("Claim for $32");
  await expect(details(page).getByTestId("p1b-action")).toHaveCSS("background-color", red);
  await details(page).getByTestId("p1b-scroll").evaluate(el => { el.scrollTop = el.scrollHeight; });
  await expect(details(page).getByTestId("p1b-action")).toBeInViewport({ ratio: 0.99 });
  await info.attach("reserve-details", { body: await page.screenshot(), contentType: "image/png" });
  await button(page, "Close details").click();
  await button(page, "Pizza").click();
  await expect(action).toBeDisabled();
  await expect(action).not.toHaveCSS("background-color", red);
});

test("[#381 RD-03] D-53 T-8 T-104 close scrolled details, keep the same video and respect pause on a downward swipe", async ({ page, isMobile }, info) => {
  await page.setViewportSize({ width: 390, height: 580 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/prosper");
  await button(page, "Indian").click();
  const slide = active(page);
  const video = slide.locator("video");
  const opener = slide.getByTestId("p1a-quiet");
  const sheet = details(page);
  const close = button(page, "Close details");
  const clock = () => video.evaluate((v: HTMLVideoElement) => v.currentTime);
  await expect.poll(clock).toBeGreaterThan(0.5);
  const original = await video.elementHandle();
  if (isMobile) await opener.tap(); else await opener.click();
  await expect(sheet).toBeVisible();
  await expect(video).toHaveJSProperty("paused", true);
  const position = await clock();
  const scroll = sheet.getByTestId("p1b-scroll");
  await scroll.evaluate(el => { el.scrollTop = el.scrollHeight; });
  expect(await scroll.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  await expect(close).toBeInViewport({ ratio: 1 });
  expect((await close.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await info.attach("scrolled-details", { body: await page.screenshot(), contentType: "image/png" });
  if (isMobile) await close.tap(); else await close.click();
  await expect(sheet).toHaveCount(0);
  await expect(opener).toBeFocused();
  await expect(button(page, "Indian")).toHaveAttribute("aria-pressed", "true");
  await expect(slide.getByTestId("p1a-name")).toHaveText("Biryani Family Tray");
  expect(await video.evaluate((el, previous) => el === previous, original)).toBe(true);
  await expect(video).toHaveJSProperty("paused", false);
  await expect.poll(clock).toBeGreaterThan(position);
  await video.evaluate((v: HTMLVideoElement) => v.pause());
  const pausedAt = await clock();
  for (const atBottom of [false, true]) {
    await opener.click();
    await expect(sheet).toBeInViewport({ ratio: 0.99 });
    await expect.poll(() => sheet.evaluate(el => el.getAnimations().every(a => a.playState !== "running"))).toBe(true);
    if (atBottom) {
      await scroll.evaluate(el => { el.scrollTop = el.scrollHeight; });
      expect(await scroll.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    } else await expect.poll(() => scroll.evaluate(el => el.scrollTop)).toBe(0);
    const box = (await sheet.getByTestId("p1b-handle").boundingBox())!;
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    if (isMobile) {
      const touch = await page.context().newCDPSession(page);
      try {
        for (let i = 0; i <= 8; i++)
          await touch.send("Input.dispatchTouchEvent", { type: i ? "touchMove" : "touchStart", touchPoints: [{ x, y: y + i * 10 }] });
        await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      } finally { await touch.detach(); }
    } else {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x, y + 80, { steps: 8 });
      await page.mouse.up();
    }
    await expect(sheet).toHaveCount(0);
    await expect(opener).toBeFocused();
    await expect(video).toHaveJSProperty("paused", true);
    expect(await clock()).toBeCloseTo(pausedAt, 2);
  }
  await page.keyboard.press("ArrowRight");
  await expect(slide.getByTestId("p1a-name")).toHaveText("Goat Dum Biryani");
});

test("[#381 RD-03] D-38 D-53 T-8 T-104 return to videos within thumb reach at every scroll position", async ({ page, isMobile }, info) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/prosper");
  await button(page, "Indian").click();
  const opener = active(page).getByTestId("p1a-quiet");
  const sheet = details(page);
  const back = button(page, "Back to videos");
  const scroll = sheet.getByTestId("p1b-scroll");
  const logo = sheet.getByRole("img", { name: "HelloDrop" });
  for (const fraction of [0, 0.5, 1]) {
    await opener.click();
    await expect(sheet).toBeInViewport({ ratio: 0.99 });
    await expect(logo).toHaveAttribute("src", "/feed-preview/hellodrop.png");
    await expect(logo).toHaveJSProperty("naturalWidth", 1057);
    await scroll.evaluate((el, f) => { el.scrollTop = (el.scrollHeight - el.clientHeight) * f; }, fraction);
    if (fraction) expect(await scroll.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    // The speech-bubble clip removes the JPEG's black border. Check the entire
    // layout box, since IntersectionObserver discounts those clipped pixels.
    await expect(logo).toBeVisible();
    await expect(logo).toBeInViewport();
    expect(await logo.evaluate(el => {
      const box = el.getBoundingClientRect();
      const header = el.parentElement!.getBoundingClientRect();
      return box.left >= Math.max(0, header.left) && box.top >= Math.max(0, header.top)
        && box.right <= Math.min(innerWidth, header.right) && box.bottom <= Math.min(innerHeight, header.bottom)
        && document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) === el;
    })).toBe(true);
    await expect(button(page, "Close details")).toBeInViewport({ ratio: 0.99 });
    await expect(back).toBeInViewport({ ratio: 0.99 });
    const rect = (await back.boundingBox())!;
    expect(rect.height).toBeGreaterThanOrEqual(44);
    expect(rect.y).toBeGreaterThanOrEqual(568 * 0.8);
    if (fraction === 1) {
      const checkout = button(page, "Try test checkout");
      await expect(checkout).toHaveCSS("background-color", red);
      await expect(checkout).toBeInViewport({ ratio: 0.99 });
      const action = (await checkout.boundingBox())!;
      expect(action.y + action.height).toBeLessThanOrEqual(rect.y);
      await info.attach("return-from-bottom", { body: await page.screenshot(), contentType: "image/png" });
    }
    if (isMobile) await back.tap(); else await back.click();
    await expect(sheet).toHaveCount(0);
    await expect(opener).toBeFocused();
    await expect(button(page, "Indian")).toHaveAttribute("aria-pressed", "true");
    await expect(active(page).getByTestId("p1a-name")).toHaveText("Biryani Family Tray");
  }
});

test("[#381 RD-03] D-4 D-5 D-40 X-24 T-8 droplet on the feed button, full logo in sheets, website, icons and Studio", async ({ page, request }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/prosper");
  const logo = await request.get(new URL(officialSrc, page.url()).href);
  expect(logo.ok()).toBe(true);
  expect(createHash("sha256").update(await logo.body()).digest("hex")).toBe(
    "eed815105e1a0438fe7c0dc648663cd6cef6a61f2ccdde435f7fdf81fd4ad290"
  );
  const mark = page.getByRole("button", { name: "About HelloDrop", exact: true });
  await expect(mark).toBeVisible();
  await expect(mark).toHaveCSS("width", "44px");
  await expect(mark).toHaveCSS("height", "44px");
  const iconOnly = mark.getByTestId("logo-icon");
  await expect(iconOnly).toHaveAttribute("width", "34");
  await expect(iconOnly.locator("image, img, text")).toHaveCount(0);
  await expect(iconOnly.locator("rect")).toHaveCSS("fill", "rgb(229, 9, 20)");
  await expect(iconOnly.getByTestId("logo-droplet")).toBeVisible();
  await expect(iconOnly.getByTestId("logo-droplet")).toHaveCSS("fill", "rgb(255, 255, 255)");
  await info.attach("feed-droplet", { body: await mark.screenshot(), contentType: "image/png" });
  await mark.click();
  const about = page.getByRole("dialog").getByRole("img", { name: "HelloDrop" });
  await expect(about).toHaveAttribute("src", officialSrc);
  await expect(about).toHaveJSProperty("naturalWidth", 1057);
  await page.keyboard.press("Escape");
  await active(page).getByTestId("p1a-quiet").click();
  await expect(details(page).getByRole("img", { name: "HelloDrop" })).toHaveAttribute("src", officialSrc);
  await page.goto("/studio/discover");
  await expectOfficialLogo(page.getByTestId("logo-icon"));
  await page.goto("/");
  await expectOfficialLogo(page.getByTestId("home-link"));
  await expect(page.getByTestId("footer-wordmark")).toHaveText("helloDROP");
  const touch = await page.locator('head link[rel="apple-touch-icon"]').first().getAttribute("href");
  expect(touch).toBeTruthy();
  const icon = await request.get(new URL(touch!, page.url()).href);
  expect(createHash("sha256").update(await icon.body()).digest("hex")).toBe(
    "f6a35adf61ce45734f01a1e34635aec84ae530eede590fabad4e1f637e5b4b7d"
  );
  await info.attach("official-header", { body: await page.getByTestId("home-link").screenshot(), contentType: "image/png" });
});
