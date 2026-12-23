import { END, origin } from "./fixtures/instants";
/** #413 supersedes the static HTML requirement for the homepage. */
import { test, expect } from "@playwright/test";
import { createElement } from "react";
import { readFileSync } from "node:fs";
import { Calendar } from "../../app/release";
const { renderToStaticMarkup } = require("react-dom/server");

test("[#192 RD-01] [#413 RD-01] [#413 RD-03] S-3 D-17 T-5 T-8 homepage expiry is evaluated per request", async ({request}) => {
  const manifest = JSON.parse(readFileSync(".next/prerender-manifest.json", "utf8"));
  expect(Object.keys(manifest.routes)).not.toContain("/");
  for (const [offset, expected] of [[1, "UPCOMING"], [2, "ENDED"], [3, "ENDED"]] as const) {
    const response = await request.get(origin(offset) + "/");
    expect(response.ok()).toBe(true);
    expect(response.headers()["cache-control"]).toMatch(/no-store/);
    const html = (await response.text()).split("<script>self.__next_f")[0].replace(/<!-- -->/g, "");
    expect(html).toContain("DROP #01 · " + expected);
    expect(html.includes("This Drop has ended")).toBe(expected === "ENDED");
    expect(html).toContain("Join DropList");
  }
});

test("[#413 RD-01] [#413 RD-03] S-3 D-38 T-3 T-8 expired homepage first paint without JavaScript", async ({ browser }) => {
  const page = await browser.newPage({ javaScriptEnabled: false });
  try {
    await page.goto(origin(2) + "/");
    const card = page.getByTestId("featured");
    await expect(card.getByText("This Drop has ended", {exact:true})).toBeVisible();
    await expect(card.getByRole("button", {name:/Remind me/i})).toHaveCount(0);
    await expect(card.getByRole("button", {name:/Join DropList/i})).toBeVisible();
  } finally {
    await page.close();
  }
});

test("[#192 RD-02] [#413 RD-02] D-17 X-7 T-5 T-26 after the cutoff the mounted Calendar shows only the ended state", async ({ page }) => {
  await page.clock.setFixedTime(Date.parse("2026-12-18T02:00:01Z"));
  await page.goto(origin(3)+"/");
  const card = page.getByTestId("featured");
  await expect(card.getByText("This Drop has ended", { exact: true })).toHaveCount(1);
  await expect(card.getByRole("button", {name:/Remind me/i})).toHaveCount(0);
  await card.getByRole("button", {name:/Join DropList/i}).click();
  await expect(page.getByTestId("droplist-sheet").locator("input[name=consent]")).not.toBeChecked();
  await expect(card.getByText("Back soon")).toHaveCount(0);
  await expect(page.getByText("Back soon")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Claim this Drop/ })).toHaveCount(0);
});

test("[#192 RD-03] before the cutoff with no payment URL the card is not purchasable", async ({ page }) => {
  await page.clock.setFixedTime(Date.parse("2026-12-18T01:59:59Z"));
  await page.goto("/");
  const card = page.getByTestId("featured");
  await expect(card.getByText("Regular Taco Family Meal", { exact: true })).toBeVisible();
  await expect(card.getByText("Serves 4–6 · 25 meals total", { exact: true })).toBeVisible();
  await expect(card.getByRole("button", { name: "Back soon", exact: true })).toBeDisabled(); // v9 disabled Claim
  await expect(card.getByRole("link", { name: /Claim this Drop/ })).toHaveCount(0);
  expect(await page.content()).not.toContain("client_reference_id");
  expect(renderToStaticMarkup(createElement(Calendar, { serverNow: 0 }))).not.toContain("client_reference_id");
});

test("[#192 RD-04] header carries the speech-bubble lockup with droplet and tail and no circle", async ({ page }) => {
  await page.goto("/");
  const l = page.getByRole("banner").getByRole("link", { name: "HelloDrop", exact: true });
  const icon = l.getByTestId("logo-lockup");
  await expect(icon.getByTestId("logo-droplet")).toHaveCount(1);
  await expect(icon.getByTestId("logo-tail")).toHaveCount(1);
  await expect(l.getByTestId("wordmark")).toHaveCount(0);
  await expect(page.getByRole("banner").locator("circle")).toHaveCount(0);
});

// The keyless server runs the SAME artifact built at UPCOMING, with its real
// request-time clock. This archived release ended in December 2026.
test("[#413 RD-01] [#413 RD-02] [#413 RD-03] D-17 X-7 S-3 T-5 T-26 T-8 stale build and skewed device keep the ended homepage through hydration", async ({page}) => {
  const site = origin(4);
  await page.clock.setFixedTime(END - 86400000);
  const response = await page.goto(site + "/");
  expect(response?.headers()["cache-control"]).toMatch(/no-store/);
  expect((await response!.text()).replace(/<!-- -->/g, "")).toContain("DROP #01 · ENDED");
  const card = page.getByTestId("featured");
  await expect(page.locator("[data-clock-ready=true]")).toHaveCount(1);
  await page.evaluate(() => window.dispatchEvent(new Event("pageshow")));
  await expect(card.getByText("This Drop has ended", {exact:true})).toBeVisible();
  await expect(card.getByRole("button", {name:/Remind me/i})).toHaveCount(0);
  const phone = "2025550148";
  const reminders = site + "/api/reminders";
  const count = async () => (await (await page.request.get(reminders)).json()).count;
  const before = await count();
  const late = await page.request.post(reminders, {data:{scope:"drop:fuzzys-taco-shop-drop-1", phone, consent:true}});
  expect(late.status()).toBe(410);
  expect(await count()).toBe(before);
  await card.getByRole("button", {name:/Join DropList/i}).click();
  const sheet = page.getByTestId("droplist-sheet");
  await sheet.locator("input[name=phone]").fill(phone);
  await sheet.locator("input[name=consent]").check();
  await sheet.getByRole("button", {name:"Join DropList", exact:true}).click();
  const member = card.getByRole("button", {name:/On the DropList/i});
  await expect(member).toBeVisible();
  await member.click();
  await sheet.getByRole("button", {name:"Leave the DropList"}).click();
  await expect(card.getByRole("button", {name:/Join DropList/i})).toBeVisible();
});
