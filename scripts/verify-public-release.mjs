import { checkPublicContent } from "./public-content.mjs";
import assert from "node:assert/strict";
import { readFile, readdir, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";

assert.equal(process.env.LIVE_PAYMENTS ?? "off", "off", "Public verification requires live payments off");
const origin = new URL(process.argv[2] ?? "http://127.0.0.1:3143").origin;
const shortlist = await readFile("data/scout/frisco-indian-shortlist.md", "utf8");
const names = [...shortlist.matchAll(/^\| \d+ \| ([^|]+) \|/gm)].map(m => m[1].trim());
assert.equal(names.length, 10);
function clean(body, source) {
  checkPublicContent(body, source, names);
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
// The manifest is authoritative. Also exercise source API handlers using both verbs
// on the isolated local build only. Never POST to a supplied remote target.
assert.deepEqual(Object.keys(routes).sort(), expected.sort(), "Unexpected public route set");
if (origin === "http://127.0.0.1:3143") {
  for (const file of await readdir("app/api", {recursive:true})) {
    if (!file.endsWith("/route.ts") || file === "version/route.ts") continue;
    const path = "/api/" + file.slice(0,-"/route.ts".length);
    for (const method of ["GET","POST"]) {
      const response = await fetch(origin + path, { method, redirect:"manual" });
      assert.equal(response.status,404,method+" "+path);
    }
  }
}
for (const endpoint of ["droplist", "alerts", "reminders"]) {
  for (const method of ["GET", "POST", "DELETE", "PATCH", "PUT", "OPTIONS", "HEAD"]) {
    const response = await fetch(origin + "/api/" + endpoint, { method, redirect: "manual" });
    assert.equal(response.status, 404);
    assert.equal(await response.text(), "");
  }
}
for (const host of ["www.hellodrop.ai", "studio.hellodrop.ai"]) {
  const homepage = await fetch(origin + "/", {headers:{Host:host}, redirect:"manual"});
  assert.equal(homepage.status, 200, host);
  assert.equal(homepage.headers.get("location"), null);
  // Static marketing pages must never acquire the private staging cache policy.
  assert.doesNotMatch(homepage.headers.get("cache-control") ?? "", /private|no-store/i);
  assert.equal(homepage.headers.get("vercel-cdn-cache-control"), null);
  assert.match(await homepage.text(), /First Drops coming soon/);
}
const blocked = await fetch(origin + "/studio/discover", {redirect:"manual"});
assert.equal(blocked.status, 404);
assert.equal(await blocked.text(), "Not found");
const version = await fetch(origin + "/api/version");
assert.equal(version.status, 200);
const metadata = await version.json();
assert.deepEqual(Object.keys(metadata).sort(), ["commit","environment"].sort());
if (process.env.EXPECTED_COMMIT) assert.equal(metadata.commit, process.env.EXPECTED_COMMIT);
for (const [status, paths] of [[200, ["/", "/for-restaurants", "/terms", "/privacy"]], [404, ["/access", "/pickup/offer", "/creator/maya", "/from/maya", "/p1a-preview", "/studio/pilot", "/api/refund", "/scanner", "/pickup", "/passes", "/checkout/return", "/api/pilot-stripe", "/api/verify-pilot", "/api/simulation", "/api/studio-drafts", "/api/local-drops", "/local-feed", "/pickup/review", "/studio", "/studio/discover", "/studio/drops", "/studio/drops/setup", "/d", "/d/fuzzys-taco-shop-drop-1", "/confirm", "/discover", "/drops", "/r/fuzzys-taco-shop", "/feed-preview/biryani.webp", "/p1a-fixtures/biryani.webp", "/api/droplist", "/api/alerts", "/api/reminders"]]]) {
  for (const path of paths) for (const headers of [{}, { RSC: "1" }]) {
    const res = await fetch(origin + path, { headers, redirect: "follow" });
    assert.equal(new URL(res.url).pathname, path);
    assert.equal(res.status, status, path);
    clean(await res.text(), path);
  }
}
await mkdir("public-release-evidence", { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  for (const [path, file] of [["/", "homepage"], ["/for-restaurants", "for-restaurants"], ["/terms","terms"], ["/privacy","privacy"]]) {
    await page.goto(origin + path);
    assert.equal(await page.locator("form").count(), 0);
    assert.equal(await page.locator('header image[href="/hellodrop.svg"]').count(), 1);
    for (const path of ["/hellodrop.svg", "/feed-preview/hellodrop.png"])
      assert.equal((await page.request.get(origin + path)).status(), 200);
    const mark = page.locator("footer").getByTestId("footer-wordmark");
    assert.equal(await mark.count(), 1);
    assert.equal(await mark.textContent(), "helloDROP");
    assert.equal(await mark.evaluate(el => getComputedStyle(el).color), "rgb(255, 255, 255)");
    const {red} = JSON.parse(await readFile("lib/brand.json","utf8"));
    const rgb = [1,3,5].map(i => parseInt(red.slice(i,i+2),16)).join(", ");
    assert.equal(await mark.locator("b").textContent(), "DROP");
    assert.equal(await mark.locator("b").evaluate(el => getComputedStyle(el).color), "rgb("+rgb+")");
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
