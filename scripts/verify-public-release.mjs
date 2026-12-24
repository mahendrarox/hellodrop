import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const origin = new URL(process.argv[2] ?? "http://127.0.0.1:3143").origin;
const shortlist = await readFile("data/scout/frisco-indian-shortlist.md", "utf8");
const names = [...shortlist.matchAll(/^\| \d+ \| ([^|]+) \|/gm)].map(m => m[1].trim());
assert.equal(names.length, 10);
const forbidden = ["sk_live_", "STRIPE_SECRET_KEY", "supabase.co", "api.stripe.com", "twilio", "fuzzy", ...names, "Get Drop Alerts", "Text STOP to opt out", "Reply STOP", "Msg & data rates", "hd-droplist-phone", "hd-reminder-phone"];
function clean(body, source) {
  body = body.replaceAll("&amp;", "&").replace(/&(?:apos|#39|#x27);/gi, "'").replaceAll("’", "'");
  for (const word of forbidden) assert.ok(!body.toLowerCase().includes(word.toLowerCase()), "Unexpected public content in " + source);
  assert.doesNotMatch(body, /<input\b[^>]*type=["\x27]tel/i, source);
}
async function scan(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await scan(path);
    else clean(await readFile(path, "utf8"), path);
  }
}
await scan("public");
await scan(".next/static");
await scan(".next/server");
const routes = JSON.parse(await readFile(".next/server/app-paths-manifest.json", "utf8"));
const expected = ["/page", "/for-restaurants/page", "/terms/page", "/privacy/page",
  "/api/version/route", "/api/droplist/route", "/api/alerts/route", "/api/reminders/route",
  "/_global-error/page", "/_not-found/page", "/icon.svg/route", "/apple-icon.png/route"];
assert.deepEqual(Object.keys(routes).sort(), expected.sort());
for (const endpoint of ["droplist", "alerts", "reminders"]) {
  for (const method of ["GET", "POST", "DELETE", "PATCH", "PUT", "OPTIONS", "HEAD"]) {
    const response = await fetch(origin + "/api/" + endpoint, { method, redirect: "manual" });
    assert.equal(response.status, 404);
    assert.equal(await response.text(), "");
  }
}
const blocked = await fetch(origin + "/studio/discover", {redirect:"manual"});
assert.equal(blocked.status, 404);
assert.equal(await blocked.text(), "Not found");
const version = await fetch(origin + "/api/version");
assert.equal(version.status, 200);
const metadata = await version.json();
assert.deepEqual(Object.keys(metadata), ["commit"]);
if (process.env.EXPECTED_COMMIT) assert.equal(metadata.commit, process.env.EXPECTED_COMMIT);
for (const [status, paths] of [[200, ["/", "/for-restaurants", "/terms", "/privacy"]], [404, ["/studio", "/studio/discover", "/studio/drops", "/d", "/d/fuzzys-taco-shop-drop-1", "/confirm", "/discover", "/drops", "/r/fuzzys-taco-shop", "/api/droplist", "/api/alerts", "/api/reminders"]]]) {
  for (const path of paths) for (const headers of [{}, { RSC: "1" }]) {
    const res = await fetch(origin + path, { headers, redirect: "follow" });
    assert.equal(new URL(res.url).pathname, path);
    assert.equal(res.status, status, path);
    clean(await res.text(), path);
  }
}
const logoPath = "/feed-preview/hellodrop.jpg";
const logo = await fetch(origin + logoPath);
assert.equal(logo.status, 200);
assert.equal(createHash("sha256").update(Buffer.from(await logo.arrayBuffer())).digest("hex"),
  "08c2a75e238576bf2c98069ca8b075a5196816238055d757bb636a3b271f46a7");
await mkdir("public-release-evidence", { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  for (const [path, file] of [["/", "homepage"], ["/for-restaurants", "for-restaurants"], ["/terms","terms"], ["/privacy","privacy"]]) {
    await page.goto(origin + path);
    assert.equal(await page.locator("header svg image").getAttribute("href"), logoPath);
    assert.equal(await page.locator("form").count(), 0);
    if (path === "/") await page.getByRole("heading", { name: "First Drops coming soon" }).waitFor();
    const headings = { "/": /Great food.*Limited Drops.*Gone fast/i, "/terms": "Terms of Use",
      "/privacy": "Privacy Policy", "/for-restaurants": "Know what to sell before you cook." };
    await page.getByRole("heading", {level: 1, name: headings[path]}).waitFor();
    assert.equal(new URL(await page.locator('link[rel="canonical"]').getAttribute("href")).href, "https://www.hellodrop.ai" + path);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, path);
    const footer = page.getByRole("navigation", {name: "Footer"}).getByRole("link");
    assert.deepEqual(await footer.evaluateAll(links => links.map(link => link.pathname)), ["/for-restaurants", "/terms", "/privacy"]);
    for (const link of await footer.all()) {
      const box = await link.boundingBox();
      assert.ok(box && box.width >= 44 && box.height >= 44, "Footer tap target on " + path);
    }
    const reachable = new Set();
    for (let i = 0; i < await page.locator("a[href]").count() + 2; i++) {
      await page.keyboard.press("Tab");
      reachable.add(await page.evaluate(() => document.activeElement?.closest("footer a")?.getAttribute("href")));
    }
    for (const href of ["/for-restaurants", "/terms", "/privacy"]) assert.ok(reachable.has(href), "Keyboard link " + href + " on " + path);
    if (path === "/") assert.deepEqual(await page.getByTestId("step-title").allTextContents(),
      ["Choose a Drop", "Prepay online", "Pick up at the counter"]);
    await page.screenshot({ path: "public-release-evidence/" + file + ".png", fullPage: true });
  }
} finally { await browser.close(); }
