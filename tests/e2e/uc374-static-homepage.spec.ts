import { origin } from "./fixtures/instants";
/** Issue #192 - homepage must be static. Tests carry [#192 RD-NN]. */
import { test, expect } from "@playwright/test";
import { createElement } from "react";
import { readFileSync, existsSync } from "node:fs";
import { Calendar } from "../../app/release";
const { renderToStaticMarkup } = require("react-dom/server");

test("[#192 RD-01] homepage is not force-dynamic and builds static", async () => {
  expect(readFileSync("app/page.tsx", "utf8")).not.toMatch(/force-dynamic/);
  expect(existsSync(".next/server/app/index.html")).toBe(true);
  const manifest = JSON.parse(readFileSync(".next/prerender-manifest.json", "utf8"));
  expect(Object.keys(manifest.routes)).toContain("/");
});

test("[#192 RD-02] after the cutoff the mounted Calendar shows only the ended state", async ({ page }) => {
  await page.clock.setFixedTime(Date.parse("2026-12-18T02:00:01Z"));
  await page.goto(origin(3)+"/");
  const card = page.getByTestId("featured");
  await expect(card.getByText("This Drop has ended", { exact: true })).toHaveCount(1);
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
