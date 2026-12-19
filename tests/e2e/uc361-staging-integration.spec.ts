import jsQR from "jsqr";
import { PNG } from "pngjs";
import { test, expect } from "@playwright/test";
import { END, origin } from "./fixtures/instants";

const preview = origin(4);

test("[#361 RD-01] O-13 T-70 keyless staging serves dynamic previews without enabling checkout", async ({
  request,
}) => {
  for (const path of [
    "/api/version",
    "/pass-preview",
    "/cashier-preview",
    "/settlement-preview",
    "/droplist-preview",
  ]) {
    const response = await request.get(preview + path);
    expect(response.status(), path).toBe(200);
    expect(new URL(response.url()).origin).toBe(preview);
  }
  const decision = await request.get(preview + "/api/legacy-claim");
  expect(decision.status()).toBe(200);
  expect(decision.headers()["cache-control"]).toContain("no-store");
  expect(await decision.json()).toEqual({ href: null });
});

test("[#361 RD-02] N-4 L-16 exact cutoff refuses a stale reminder while the sample pass stays available", async ({
  request,
}) => {
  const host = origin(2);
  const decision = await request.get(host + "/api/legacy-claim");
  expect(decision.headers()["x-hellodrop-server-ms"]).toBe(String(END));
  expect(await decision.json()).toEqual({ href: null });
  const reminders = host + "/api/reminders";
  const before = await (await request.get(reminders)).json();
  const result = await request.post(reminders, {
    data: { scope: "drop:fuzzys-taco-shop-drop-1", phone: "+12025550136", consent: true },
  });
  expect(result.status()).toBe(410);
  expect(await (await request.get(reminders)).json()).toEqual(before);
  expect((await request.get(host + "/pass-preview")).status()).toBe(200);
});

test("[#361 RD-03] X-7 T-33 T-34 M-5 R-14 keyless preview rehearsal on one server", async ({ page }) => {
  await page.goto(preview + "/droplist-preview");
  await expect(page.getByRole("checkbox", { name: /Join DropList/ })).not.toBeChecked();
  await page.getByRole("button", { name: "Show sample pass" }).click();
  await expect(page.getByText("Your sample pass is ready")).toBeVisible();
  await expect(page.getByText(/Reply YES/)).toHaveCount(0);

  // Separate synthetic screens. Only the pass and cashier share a fixture.
  await page.goto(preview + "/pass-preview");
  await expect(page.getByRole("img", { name: "Pickup pass QR code" })).toHaveAttribute(
    "src",
    /^data:image\/png;base64,/,
  );
  const image = await page.getByRole("img", { name: "Pickup pass QR code" }).getAttribute("src");
  const png = PNG.sync.read(Buffer.from(image!.split(",")[1], "base64"));
  const decoded = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  if (!decoded) throw Error("Sample pickup QR did not decode");
  const link = decoded.data;
  expect(link).toBe(page.url());
  expect(new URL(link).pathname).toMatch(/^\/pass-preview\/[a-f0-9]{64}$/);
  await page.goto(preview + "/cashier-preview");
  await page.getByLabel("Scan QR link or enter pass code").fill(link);
  const redeem = page.getByRole("button", { name: "Redeem pass" });
  await redeem.click();
  await expect(page.getByText("Redeemed successfully.")).toBeVisible();
  await redeem.click();
  await expect(page.getByText("Already used. Do not redeem again.")).toBeVisible();

  await page.goto(preview + "/settlement-preview");
  await expect(page.getByText(/Live payments off/)).toBeVisible();
  await expect(page.getByText("$170.00")).toBeVisible();
  await page.getByRole("button", { name: "Reconcile sample transfer" }).click();
  await expect(page.getByText(/Provider confirmed no money moved/)).toBeVisible();
});
