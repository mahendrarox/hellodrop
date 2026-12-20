// #364. No user-supplied destination, share URL, database connection or provider.
import { webkit, devices, expect } from "@playwright/test";
import { setTimeout as delay } from "node:timers/promises";

export const origin = "https://hellodrop-staging-git-delivery-issue-364-dealspros-projects.vercel.app";
const path = "/rehearsal/@marco";
const auth = (token) => ({ "x-vercel-trusted-oidc-idp-token": token });

export function permitted(url, method) {
  const u = new URL(url);
  return (
    method === "GET" &&
    u.origin === origin &&
    !u.username &&
    !u.password &&
    (u.pathname === path ||
      u.pathname === "/rehearsal/%40marco" ||
      ["/_next/static/", "/rehearsal-runtime/", "/p1a-fixtures/"].some((prefix) =>
        u.pathname.startsWith(prefix),
      ))
  );
}

export async function matches(sha, token, request = fetch) {
  if (!/^[0-9a-f]{40}$/.test(sha) || !token) throw Error("Missing revision or preview identity");
  const response = await request(origin + "/api/version", {
    headers: auth(token),
    redirect: "manual",
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
  });
  if ([401, 403].includes(response.status) || (response.status >= 300 && response.status < 400))
    throw Error("Staging access refused. Check the preview-only Trusted Sources rule.");
  return response.status === 200 && (await response.json()).commit === sha;
}

export async function verifyJourney(page, base) {
  const button = (name) => page.getByRole("button", { name, exact: true });
  const tap = (name) => button(name).tap();
  const shown = (text) => expect(page.getByText(text, { exact: true })).toBeVisible({ timeout: 15000 });
  await page.goto(base + path, { waitUntil: "domcontentloaded" });
  await expect(button("Reserve for $25.00")).toBeVisible({ timeout: 45000 });
  await shown("Staging · Test order");
  await shown("No charges, texts or payouts");
  await shown("Via @marco");
  await expect(page.getByRole("checkbox")).not.toBeChecked();
  await tap("Add tray");
  await tap("Reserve for $50.00");
  await shown("2 held · 23 still available");
  await tap("Simulate payment · $50.00");
  await expect(page.getByRole("img", { name: "Test pickup QR code" })).toBeVisible();
  const order = await page.getByText(/^Order [0-9a-f]{8}$/).innerText();
  await tap("Switch to cashier");
  await tap("Scan displayed QR");
  await shown("Pickup confirmed");
  await tap("Scan again");
  await shown("Already redeemed · no second pickup");
  await tap("View creator earnings");
  await shown(order);
  await shown("Pending reconciliation");
  await expect(page.locator("strong")).toHaveText("$1.50");
  await shown("$42.50");
  await tap("Reconcile test payment");
  await shown("Payment matched · 1 pickup");
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(button("View creator earnings")).toBeVisible({ timeout: 45000 });
  await tap("View creator earnings");
  await shown(order);
  await shown("Payable");
  await expect(page.locator("strong")).toHaveText("$1.50");
  await shown("Payment matched · 1 pickup");
}

export async function runHosted(sha, issueToken) {
  const deadline = Date.now() + 6 * 60_000;
  while (!(await matches(sha, await issueToken()))) {
    if (Date.now() >= deadline) throw Error("Preview never served the requested SHA");
    await delay(10000);
  }
  const browser = await webkit.launch();
  try {
    const context = await browser.newContext({ ...devices["iPhone 13"], serviceWorkers: "block" });
    const token = await issueToken();
    // Never put the credential in page JS, a URL, a trace or a redirect.
    await context.route("**/*", async (route) => {
      const req = route.request();
      if (!permitted(req.url(), req.method())) return route.abort();
      try {
        const response = await route.fetch({ headers: auth(token), maxRedirects: 0, timeout: 30000 });
        if (response.status() >= 300 && response.status() < 400) return route.abort();
        await route.fulfill({ response });
      } catch {
        await route.abort().catch(() => {});
      }
    });
    const page = await context.newPage();
    page.setDefaultTimeout(25000);
    await verifyJourney(page, origin);
    if (!(await matches(sha, await issueToken()))) throw Error("Preview changed during verification");
  } finally {
    await browser.close();
  }
}
