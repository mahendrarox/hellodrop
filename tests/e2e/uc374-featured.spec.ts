import { expectOfficialLogo } from "./fixtures/official-logo";
import { test, expect, type Page } from "@playwright/test";
import { createElement } from "react";
import { Release, Calendar } from "../../app/release";
import { legacyClaimHref } from "../../lib/release/legacy-claim";
const { renderToStaticMarkup } = require("react-dom/server");

const before = Date.parse("2026-12-18T01:59:59.999Z");
const link = new URL("/test", "https://example.invalid").href;
const label = "Claim this Drop — $25";
const card = (page: Page) => page.getByTestId("featured");
const bar = (page: Page) => page.getByTestId("mobile-claim");
async function open(page: Page, width = 390) {
  await page.setViewportSize({width,height:900});
  await page.clock.setFixedTime(before);
  await page.goto("/");
}
// Render alternative configurations without introducing test overrides into the checkout URL.
async function fixture(page: Page, url?: string, empty = false) {
  const html = renderToStaticMarkup(createElement(Release, {
    now: before, mobile: true, claimHref: legacyClaimHref({ LIVE_PAYMENTS: "on", NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: url }), offer: empty ? null : undefined,
  }));
  await page.getByTestId("release-calendar").evaluate((el, markup) => {
    el.querySelectorAll(":scope > :not(h2)").forEach(node => node.remove());
    el.insertAdjacentHTML("beforeend", markup);
  }, html as string);
}
test("[#186 RD-01] exact release facts", async ({page}) => {
  await open(page);
  for (const s of ["DROP #01 · UPCOMING","Fuzzy's Taco Shop","Regular Taco Family Meal","Serves 4–6 · 25 meals total","Thu, Dec 17 · 5–8 PM pickup","13881 Midway Rd Ste 105, Farmers Branch"])
    await expect(card(page).getByText(s,{exact:true})).toBeVisible();
});
test("[#186 RD-02] fixed cap and counter instructions", async ({page}) => {
  await open(page);
  for (const s of ["$25","Serves 4–6 · 25 meals total","Prepaid — give your name and phone number at the counter.","No-shows are not refunded — your meal is made for you."])
    await expect(card(page).getByText(s,{exact:true})).toBeVisible();
  await expect(card(page).locator("s,del,strike")).toHaveCount(0);
  expect(await card(page).innerText()).not.toMatch(/remaining|left|sold out/i);
});
test("[#186 RD-03][#190 RD-09] unset payment destination", async ({page}) => {
  await open(page);
  expect(await page.content()).not.toContain("client_reference_id");
  await expect(card(page).getByRole("button",{name:"Back soon",exact:true})).toBeDisabled(); // v9 disabled Claim, reminder retained
  await expect(card(page).locator("a")).toHaveCount(2); // #221 storefront + #226 Drop page links, no claim link
  await expect(card(page).getByRole("link",{name:"Fuzzy's Taco Shop",exact:true})).toHaveAttribute("href","/r/fuzzys-taco-shop");
});
test("[#186 RD-04] safe external payment link", async ({page}) => {
  await open(page); await fixture(page,link);
  const a = card(page).getByRole("link",{name:label,exact:true});
  await expect(a).toHaveAttribute("href",link+"?client_reference_id=hellodrop-site");
  await expect(a).toHaveAttribute("rel","noopener noreferrer");
  await expect(a).toHaveAttribute("target","_blank");
});
test("[#186 RD-05] invalid URLs fail closed", async ({page}) => {
  await open(page);
  for (const s of ["https://","http://example.invalid","https:bad","https://a b",""]) {
    await fixture(page,s);
    await expect(card(page).getByRole("button",{name:"Back soon",exact:true})).toBeDisabled();
    await expect(page.locator(".hd-action[href]")).toHaveCount(0);
  }
});
test("[#186 RD-06] pickup end in Chicago", async ({page}) => {
  await open(page);
  await page.evaluate(()=>scrollTo(0,document.body.scrollHeight));
  await expect(bar(page)).toBeVisible();
  await expect(card(page).getByText("This Drop has ended")).toHaveCount(0);
  await page.clock.setFixedTime(before+1);
  await page.route("**/api/legacy-claim", route => route.fulfill({
    json:{href:null}, headers:{"x-hellodrop-server-ms":String(before+1)}
  }));
  await page.evaluate(()=>window.dispatchEvent(new Event("pageshow")));
  await expect(card(page).getByText("This Drop has ended",{exact:true})).toBeVisible();
  await expect(page.locator(".hd-action, .hd-bar")).toHaveCount(0);
});
test("[#186 RD-07] zero releases", async ({page}) => {
  await open(page); await fixture(page,link,true);
  await expect(page.locator(".hd-empty h3")).toHaveText("Next Drop coming soon");
  await expect(page.getByTestId("calendar-placeholder")).toHaveText("Drops will appear here when a restaurant release is live. Nothing is listed until it's real.");
  await expect(page.locator(".hd-ticket,.hd-action,form:not(.hd-alerts *)")).toHaveCount(0);
});
test("[#186 RD-08] branded slot without media", async ({page}) => {
  const media:string[]=[];
  page.on("request", r=>{if(r.url().includes("approved-video")) media.push(r.url())});
  await open(page);
  await expect(page.getByTestId("brand-slot").locator("svg")).toBeVisible();
  await expect(page.locator("img, video")).toHaveCount(0);
  expect(media).toEqual([]);
});
test("[#186 RD-09] live mobile bar", async ({page}) => {
  await open(page); await fixture(page,link);
  await expect(bar(page)).toBeVisible();
  await expect(bar(page)).toHaveCSS("position","fixed");
  await expect(bar(page).locator("strong")).toHaveText("$25");
  await expect(bar(page).getByRole("link",{name:label,exact:true})).toHaveAttribute("href",link+"?client_reference_id=hellodrop-site");
});
test("[#186 RD-10] mobile bar clears footer", async ({page}) => {
  await open(page);
  await page.evaluate(()=>scrollTo(0,document.body.scrollHeight));
  await expect(bar(page).getByRole("button",{name:"Back soon",exact:true})).toBeDisabled();
  await expect(bar(page).locator("strong")).toHaveText("$25");
  await page.evaluate(()=>scrollTo(0,document.body.scrollHeight));
  await expect(page.getByTestId("footer-promise")).toBeInViewport();
  expect(await page.locator("footer p").last().evaluate(e=>e.getBoundingClientRect().bottom)).toBeLessThan((await bar(page).boundingBox())!.y);
});
async function layout(page:Page,width:number){
  await open(page,width);
  for(const id of ["hero","featured","how-drops-work","restaurants","footer-promise"])
    await expect(page.getByTestId(id)).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
}
test("[#186 RD-11] desktop layout",async({page})=>{
  await layout(page,1440);
  await expect(bar(page)).toHaveCount(0);
});
test("[#186 RD-12] phone layout",async({page})=>{await layout(page,390)});
test("[#186 RD-13] public metadata",async({page})=>{
  await open(page);
  await expect(page).toHaveTitle("HelloDrop — Limited Food Drops Near You");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content","Discover limited-batch food drops from local restaurants. Prepaid orders. Fresh pickup.");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content","index, follow");
});
test("[#186 RD-14] home link and footer",async({page})=>{
  await open(page);
  await expect(page.getByTestId("home-link")).toHaveAccessibleName("HelloDrop");
  await expect(page.getByTestId("footer-promise")).toHaveText("Limited quantities. Prepaid orders. Fresh pickup.");
  await expect(page.getByTestId("footer-optin")).toHaveText("Text STOP to opt out.");
});
test("[#186 RD-15] approved section headings",async({page})=>{
  await open(page);
  await expect(page.locator("h1")).toHaveText("Great food. Limited Drops. Gone fast.");
  await expect(page.getByTestId("step-title")).toHaveText(["Choose a Drop","Prepay online","Pick up at the counter"]);
  await expect(page.locator("#restaurants h2")).toHaveText(["For restaurants","For creators"]);
});
test("[#186 RD-16] no unavailable services",async({page})=>{
  await open(page);
  await expect(page.locator('form:not(.hd-alerts *),input[type=email],a[href^="mailto:"]')).toHaveCount(0);
  expect(await page.locator("a").evaluateAll(as=>as.some(a=>(a as HTMLAnchorElement).pathname.startsWith("/studio")))).toBe(false);
  expect(await page.locator("body").innerText()).not.toMatch(/@|secure this drop/i);
});
test("[#186 RD-17] palette and contrast",async({page})=>{
  await open(page);
  const shell=page.locator("header").locator("..");
  await expect(shell).toHaveCSS("background-color","rgb(0, 0, 0)");
  await expect(shell).toHaveCSS("color","rgb(255, 255, 255)");
  expect(await shell.evaluate(e=>getComputedStyle(e).fontFamily.split(",")[0].replace(/"/g,""))).toBe("DM Sans");
  // #248: the disabled Back soon pill is now an outline pill (red border and text on white).
  await expect(card(page).getByRole("button",{name:"Remind me about this Drop"})).toHaveCSS("border-top-color","rgb(249, 58, 37)"); // #275
  await expectOfficialLogo(page.getByTestId("logo-lockup"));
  const gray=await page.locator("footer").evaluate(e=>getComputedStyle(e).color);
  expect(gray).toBe("rgb(179, 179, 179)");
  expect((Math.pow((Number(gray.slice(4,7))/255+.055)/1.055,2.4)+.05)/.05).toBeGreaterThanOrEqual(4.5);
});
test("[#186 RD-18] keyboard access including live claim",async({page})=>{
  await open(page); await fixture(page,link);
  const links=page.locator("a[href]:not(.hd-alerts *),button:enabled:not(.hd-alerts *)");
  await page.evaluate(()=>scrollTo(0,document.body.scrollHeight));
  await page.evaluate(()=>scrollTo(0,0));
  await expect(links).toHaveCount(12); // #205 no nav tabs + #221/#226 links + #232 footer links + #255 Terms/Privacy (home, CTA, meal, storefront, card claim, sticky claim, 5 footer); alerts panel excluded
  for(let i=0;i<12;i++){
    await page.keyboard.press("Tab");
    while (await page.evaluate(() => !!document.activeElement?.closest(".hd-alerts"))) await page.keyboard.press("Tab"); // #255: panel has its own tests
    const el=links.nth(i);
    await expect(el).toBeFocused();
    await expect(el).toHaveAccessibleName(/\S/);
    await expect(el).toHaveCSS("outline-style","solid");
    const rect=await el.boundingBox();
    expect(rect!.width).toBeGreaterThanOrEqual(44);
    expect(rect!.height).toBeGreaterThanOrEqual(44);
  }
});

const REF = "client_reference_id=hellodrop-site";
test("[#190 RD-01] step 3 is pick up at the counter, with no QR anywhere", async ({page}) => {
  await open(page);
  await expect(page.getByTestId("step-title").nth(2)).toHaveText("Pick up at the counter");
  await expect(page.getByTestId("step-body").nth(2)).toHaveText("Give your name and phone number at the restaurant.");
  expect(await page.locator("body").innerText()).not.toMatch(/QR/i);
  expect(await page.content()).not.toMatch(/\bQR\b/i);
});
test("[#190 RD-02] claim href appends attribution to a URL with no query", async ({page}) => {
  await open(page); await fixture(page,"https://pay.example.invalid/b/abc");
  await expect(card(page).getByRole("link",{name:label,exact:true})).toHaveAttribute("href","https://pay.example.invalid/b/abc?"+REF);
});
test("[#190 RD-03] claim href preserves an existing query and appends attribution", async ({page}) => {
  await open(page); await fixture(page,"https://pay.example.invalid/b/abc?prefilled_promo_code=X&a=1");
  await expect(card(page).getByRole("link",{name:label,exact:true})).toHaveAttribute("href","https://pay.example.invalid/b/abc?prefilled_promo_code=X&a=1&"+REF);
});
test("[#190 RD-04] mobile sticky bar href equals the card href", async ({page}) => {
  const url = "https://pay.example.invalid/b/abc?a=1";
  await open(page); await fixture(page,url);
  const want = url+"&"+REF;
  await expect(card(page).getByRole("link",{name:label,exact:true})).toHaveAttribute("href",want);
  await expect(bar(page).getByRole("link",{name:label,exact:true})).toHaveAttribute("href",want);
});
test("[#190 RD-05] server-rendered HTML after the cutoff is the ended state", async () => {
  const html: string = renderToStaticMarkup(createElement(Calendar, { serverNow: Date.parse("2026-12-18T02:00:00Z") }));
  expect(html).toContain("This Drop has ended");
  expect(html).not.toMatch(/Back soon|Claim this Drop|<button|hd-bar/); // #221: storefront link may remain after cutoff
  const early: string = renderToStaticMarkup(createElement(Calendar, { serverNow: before }));
  expect(early).toContain("Back soon");
});
async function barClear(page: Page, selector: string) {
  await open(page);
  const target = page.locator(selector).last();
  await target.evaluate(e => e.scrollIntoView({ block: "end" }));
  await expect(target).toBeInViewport({ ratio: 1 });
  // #238: the bar shows only once the card CTA has scrolled past; when hidden nothing can be covered.
  if (await bar(page).count() === 0) return;
  const t = (await target.boundingBox())!, b = (await bar(page).boundingBox())!;
  expect(t.y + t.height).toBeLessThanOrEqual(b.y);
}
test("[#190 RD-06] prepaid and no-show lines clear the sticky bar at 390px", async ({page}) => {
  await barClear(page, ".hd-fine");
  await barClear(page, ".hd-fine >> nth=0");
});
test("[#190 RD-07] footer promise clears the sticky bar at page bottom, 390px", async ({page}) => {
  await open(page);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const t = page.getByTestId("footer-promise");
  // Layout can still grow after load (web fonts), so re-scroll to the true bottom until the assertion holds.
  await expect(async () => {
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await expect(t).toBeInViewport({ ratio: 1 });
    const tb = (await t.boundingBox())!, b = (await bar(page).boundingBox())!;
    expect(tb.y + tb.height).toBeLessThanOrEqual(b.y);
  }).toPass();
});
