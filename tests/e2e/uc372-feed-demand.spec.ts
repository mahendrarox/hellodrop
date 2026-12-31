import { test, expect, type Page } from "@playwright/test";
import { origin } from "./fixtures/instants";
import { PNG } from "pngjs";
import { readFileSync } from "node:fs";

type ExportWindow = Window & { cardExports?: { blob: Blob; labels: string[] }[] };

test.use({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
test.setTimeout(90000);
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const save = (page: Page) => page.getByRole("link", { name: "Save PNG" });
const batch = (page: Page) => page.getByRole("region", { name: "Restaurant demand" });
async function lastOrder(page: Page) {
  await page.goto(origin(4) + "/prosper?via=marco");
  await button(page, "Claim for $32").click();
  await button(page, "Simulate 8 sold · leave 1").click({ timeout: 30000 });
  await expect(page.getByText("1 left", { exact: true })).toBeVisible();
  await expect(button(page, "Add one")).toBeDisabled();
  await button(page, "Claim for $32.00").click();
  await expect(page.getByText("1 held · 0 still available")).toBeVisible();
  await expect(save(page)).toHaveCount(0);
  await page.getByText(/Back to food feed/).click();
  await expect(page.locator('[data-testid="p1a-slide"][data-active="true"]').getByTestId("p1a-fact")).toHaveText("All being claimed");
  await button(page, "Resume checkout").click();
  await button(page, "Simulate payment · $32.00").click();
  await expect(page.getByRole("img", { name: "Test pickup QR code" })).toBeVisible();
  await expect(save(page)).toBeVisible();
  await expect(batch(page)).toContainText("9 of 9 sold · 3 orders · 3 buyers");
  return batch(page).getByRole("heading").innerText();
}
test("[#372 RD-01] [#372 RD-02] [#372 RD-03] D-17 D-18 T-6 T-113 T-115 T-116 T-33 T-63 final payment to restaurant PNG, QR and creator earnings", async ({
  page,
}, info) => {
  // Record every label on each actual export, keyed by the encoded PNG bytes.
  await page.addInitScript(() => {
    const draws = new WeakMap<HTMLCanvasElement, string[]>();
    const fill = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (value, x, y, width) {
      const labels = draws.get(this.canvas) ?? [];
      labels.push(value);
      draws.set(this.canvas, labels);
      fill.call(this, value, x, y, width);
    };
    const encode = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
      const labels = [...(draws.get(this) ?? [])];
      const card = this.width === 1080 && this.height === 1920;
      encode.call(this, (blob) => {
        if (card && blob) ((window as ExportWindow).cardExports ??= []).push({ blob, labels });
        callback(blob);
      }, type, quality);
    };
  });
  const title = await lastOrder(page);
  expect(title).toMatch(/^Sold out in /);
  await page.getByRole("link", { name: /See card/ }).click();
  await button(page, "Simulate “Tell me next time”").click();
  await expect(batch(page)).toContainText("0 confirmed next-Drop requests");
  await button(page, "Simulate non-buyer YES").click();
  const image = batch(page).getByRole("img", {
    name: /Demo.*Saffron Table.*Prosper.*Biryani Family Tray.*9 of 9 sold.*1 asked/,
  });
  await expect(image).toBeVisible();
  await expect(batch(page).getByText("1 confirmed next-Drop request", { exact: true })).toBeVisible();
  await expect(image).not.toHaveAttribute("alt", /marco|55501|pass|claim|earnings/i);
  await info.attach("restaurant-batch", {
    body: await batch(page).screenshot({ scale: "css" }),
    contentType: "image/png",
  });
  const download = page.waitForEvent("download");
  await save(page).click();
  const file = await download;
  const bytes = readFileSync(await file.path());
  const png = PNG.sync.read(bytes);
  const labels = await page.evaluate(async (base64) => {
    const downloaded = atob(base64);
    for (const entry of (window as ExportWindow).cardExports ?? []) {
      if (entry.blob.size !== downloaded.length) continue;
      const data = new Uint8Array(await entry.blob.arrayBuffer());
      if (data.every((byte, index) => byte === downloaded.charCodeAt(index))) return entry.labels;
    }
    return null;
  }, bytes.toString("base64"));
  expect(labels).toEqual([
    "Saffron Table", "Prosper   /   Biryani Family Tray", "SOLD OUT IN",
    title.replace(/^Sold out in /, ""), "9 of 9 sold", "1 asked for the next Drop",
    "DEMO   /   SIMULATED SALES",
  ]);
  expect([png.width, png.height]).toEqual([1080, 1920]);
  // WEB-05 · The brand is now the founder image instead of a fillText call.
  // Sample the delivered PNG itself, including the white O around the red drop.
  const pixel = (x: number, y: number) => {
    const offset = 4 * (y * png.width + x);
    return Array.from(png.data.subarray(offset, offset + 3));
  };
  // #523 · Interior of h, D and O on the original 2400 × 2068 kit PNG,
  // drawn at (424, 116) with width 232. Avoid the antialiased edges.
  for (const [x, y] of [[472, 172], [465, 245], [542, 231]]) {
    expect(pixel(x, y)).toEqual([255, 255, 255]);
  }
  for (const [x, y] of [[512, 156], [560, 232], [590, 278]]) {
    expect(pixel(x, y)).toEqual([229, 9, 20]);
  }
  // Check the exported pixels, including the cream glyphs inside the dark demo pill.
  let ink = 0, lettering = 0;
  for (let y = 1710; y < 1758; y++) for (let x = 268; x < 812; x++) {
    const i = (y * png.width + x) * 4;
    const [r, g, b] = png.data.subarray(i, i + 3);
    if (r < 70 && g < 60 && b < 50) ink++;
    if (r > 220 && g > 205 && b > 175) lettering++;
  }
  expect(ink).toBeGreaterThan(12000);
  expect(lettering).toBeGreaterThan(900);
  // Preserve the clear space between the request line and demo marker.
  let footerInk = 0;
  for (let y = 1585; y < 1650; y++) for (let x = 150; x < 930; x++) {
    const i = (y * png.width + x) * 4;
    if (png.data[i] !== 255 || png.data[i + 1] !== 246 || png.data[i + 2] !== 220) footerInk++;
  }
  expect(footerInk).toBe(0);
  for (const width of [320, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.reload();
  await expect(image).toBeVisible({ timeout: 30000 });
  await expect(page.getByText("$32.00 paid", { exact: true })).toBeVisible();
  await button(page, "Switch to cashier").click();
  await button(page, "Scan displayed QR").click();
  await expect(page.getByText("Pickup confirmed")).toBeVisible();
  await button(page, "Scan again").click();
  await expect(page.getByText(/Already redeemed/)).toBeVisible();
  await button(page, "View creator earnings").click();
  await button(page, "Reconcile test payment").click();
  await expect(page.getByText("Payment matched · 1 pickup")).toBeVisible();
  await expect(page.getByText("$1.50", { exact: true }).first()).toBeVisible();
  await expect(batch(page).getByRole("heading")).toHaveText(title);
  await page.getByText(/Back to food feed/).click();
  const elapsed = await page.evaluate(() =>
    Number(localStorage.getItem("hd-food-v2-biryani")?.split("|")[3]),
  );
  // The test batch opens 550 seconds before setup. Wall time may cross a minute.
  expect(elapsed).toBeGreaterThanOrEqual(550);
  expect(elapsed).toBeLessThan(660);
  await expect(
    page.locator('[data-testid="p1a-slide"][data-active="true"]').getByTestId("p1a-fact"),
  ).toHaveText("Sold out in " + Math.floor(elapsed / 60) + " minutes");
  await button(page, "View test order").click();
  await expect(image).toBeVisible({ timeout: 30000 });
});
test("[#372 RD-03] T-114 T-117 pre-cutoff refund and same-batch resale keep the first duration", async ({
  page,
}) => {
  const title = await lastOrder(page);
  await button(page, "Switch to cashier").click();
  await button(page, "Sold out · simulate full refund").click();
  await expect(batch(page)).toContainText("Reopened · card paused");
  await expect(save(page)).toHaveCount(0);
  await expect(page.getByText("Void", { exact: true })).toBeVisible();
  await button(page, "Resell to another test buyer").click();
  await expect(save(page)).toBeVisible();
  await expect(batch(page).getByRole("heading")).toHaveText(title);
  await expect(page.getByText("Order refunded")).toBeVisible();
  await expect(page.getByText("Void", { exact: true })).toBeVisible();
});
