import assert from "node:assert/strict";
import { readFile, readdir, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const origin = new URL(process.argv[2] ?? "http://127.0.0.1:3143").origin;
const shortlist = await readFile("data/scout/frisco-indian-shortlist.md", "utf8");
const names = [...shortlist.matchAll(/^\| \d+ \| ([^|]+) \|/gm)].map(m => m[1].trim());
assert.equal(names.length, 10);
const forbidden = ["fuzzy", ...names, "Get Drop Alerts", "Text STOP to opt out", "Reply STOP", "Msg & data rates", "hd-droplist-phone", "hd-reminder-phone"];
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
assert.deepEqual(Object.keys(metadata).sort(), ["commit","environment"].sort());
if (process.env.EXPECTED_COMMIT) assert.equal(metadata.commit, process.env.EXPECTED_COMMIT);
for (const [status, paths] of [[200, ["/", "/for-restaurants", "/terms", "/privacy"]], [404, ["/studio", "/studio/discover", "/studio/drops", "/d", "/d/fuzzys-taco-shop-drop-1", "/confirm", "/discover", "/drops", "/r/fuzzys-taco-shop", "/feed-preview/biryani.webp", "/p1a-fixtures/biryani.webp", "/api/droplist", "/api/alerts", "/api/reminders"]]]) {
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
    if (path === "/") await page.getByRole("heading", { name: "First Drops coming soon" }).waitFor();
    await page.screenshot({ path: "public-release-evidence/" + file + ".png", fullPage: true });
  }
} finally { await browser.close(); }
