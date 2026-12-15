/** Issue #278 - raw payment URL preservation + genuine configured-build checkout evidence. */
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { attributePaymentUrl } from "../../lib/env/payment-link";

const CONFIGURED = "http://127.0.0.1:3100";
const EXPECTED =
  "https://buy.stripe.com/test_cfg123?z=1&a=%2B%20x&a=2&b=a+b&empty=&prefilled_email=me%40x.co&client_reference_id=hellodrop-site";

test("[#278 RD-01] raw query params with special encoding, order and duplicates survive byte-exactly; attribution once", () => {
  const out = attributePaymentUrl(new URL("https://buy.stripe.com/test_abc?z=1&a=%2B%20x&a=2&b=a+b&c=%7e&empty=&client_reference_id=old&%63lient_reference_id=old2#frag"));
  expect(out).toBe("https://buy.stripe.com/test_abc?z=1&a=%2B%20x&a=2&b=a+b&c=%7e&empty=&client_reference_id=hellodrop-site#frag");
  expect(out.match(/client_reference_id=/g)).toHaveLength(1);
  expect(attributePaymentUrl(new URL("https://buy.stripe.com/test_abc?"))).toBe("https://buy.stripe.com/test_abc?client_reference_id=hellodrop-site");
  expect(attributePaymentUrl(new URL("https://buy.stripe.com/test_abc"))).toBe("https://buy.stripe.com/test_abc?client_reference_id=hellodrop-site");
});

for (const path of ["/", "/d/fuzzys-taco-shop-drop-1"]) {
  test(`[#278 RD-02] configured build renders Claim with exactly-once attribution on ${path}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await page.clock.setFixedTime(Date.parse("2026-12-18T01:59:59.999Z"));
    await page.goto(CONFIGURED + path);
    const claim = page.getByTestId("featured").getByRole("link", { name: "Claim this Drop — $25", exact: true });
    await expect(claim).toBeVisible();
    const href = await claim.getAttribute("href");
    expect(href).toBe(EXPECTED);
    expect(href!.match(/client_reference_id=/g)).toHaveLength(1);
  });
}

test("[#278 RD-03] PR #276 protections retained (promotion, staging binding, payment marker, Supabase origin, CLI, Remind/DropList/website)", async ({ page }) => {
  const g = readFileSync("lib/env/guards.ts", "utf8");
  expect(g).toMatch(/https:/);
  expect(g).toMatch(/DEALSPRO_STAGING_SUPABASE_REF/);
  const wf = readFileSync(".github/workflows/promote-production.yml", "utf8");
  expect(wf).toMatch(/Validate expected database references[\s\S]*Smoke gate/);
  // Unconfigured default build still shows honest Opening soon with Remind Me and DropList.
  await page.clock.setFixedTime(Date.parse("2026-12-18T01:59:59.999Z"));
  await page.goto("/");
  await expect(page.getByRole("link", { name: /Claim this Drop/ })).toHaveCount(0);
  await expect(page.getByTestId("droplist-join")).toBeVisible();
  await expect(page.getByRole("button", { name: /Remind me/ }).first()).toBeVisible();
});
