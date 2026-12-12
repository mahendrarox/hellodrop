/** Issue #186 - UC-374 customer-ready homepage, rendered tests. Tests carry [#186 RD-NN]. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SiteShell, ACCENT, SHELL_BG, SHELL_MUTED, SHELL_TEXT, PROMISE } from "../../app/site-shell";
import { HomeSections, HERO_TAGLINE, ZERO_LIVE_COPY, ZERO_LIVE_HEADING } from "../../app/home-sections";
import { metadata } from "../../app/page";
import { DROP_1 } from "../../lib/home/featured-drop";

const URL_OK = "https://pay.example.test/drop-one-test";
const BEFORE = new Date("2026-12-17T19:59:59-06:00");
const AFTER = new Date("2026-12-17T20:00:01-06:00");
const NOW = new Date("2026-12-12T12:00:00-06:00");

function render(o: { featured?: typeof DROP_1 | null; url?: string; now?: Date } = {}) {
  const featured = o.featured === undefined ? DROP_1 : o.featured;
  return renderToStaticMarkup(createElement(SiteShell, null, createElement(HomeSections, { featured, paymentUrl: o.url, now: o.now ?? NOW })));
}
const text = (html: string) => html.replace(/<style>.*?<\/style>/g, "").replace(/<[^>]+>/g, "\n").replace(/&#x27;/g, "'").replace(/&amp;/g, "&");
const card = (html: string) => html.match(/<article data-testid="featured-card".*?<\/article>/s)?.[0] ?? "";
const anchors = (html: string) => [...html.matchAll(/<a\s[^>]*>/g)].map((m) => m[0]);

const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

describe("UC-374 homepage", () => {
  it("[#186 RD-01] the featured card renders the six exact locked facts", () => {
    const t = text(card(render()));
    for (const s of ["Drop #1", "Fuzzy's Taco Shop", "Regular Taco Family Meal", "Serves 4–6", "Thu Dec 17 · 5–8 PM pickup", "13881 Midway Rd Ste 105, Farmers Branch"]) {
      assert.ok(t.split("\n").map((l) => l.trim()).includes(s), s);
    }
  });

  it("[#186 RD-02] price, cap, prepaid and no-show lines are exact; no remaining count or was-price", () => {
    const c = card(render());
    const t = text(c).split("\n").map((l) => l.trim());
    for (const s of ["$25", "Only 25 available", "Prepaid — give your name and phone number at the counter.", "No-shows are not refunded — your meal is made for you."]) assert.ok(t.includes(s), s);
    assert.doesNotMatch(c, /\bleft\b|remaining|units/i);
    assert.doesNotMatch(c, /<(s|del|strike)[\s>]|line-through/i);
  });

  it("[#186 RD-03] with the payment URL unset the claim control is a disabled 'Opening soon' button, not a link", () => {
    for (const url of [undefined, ""]) {
      const c = card(render({ url }));
      assert.match(c, /<button[^>]*data-testid="card-claim"[^>]*disabled=""[^>]*>Opening soon<\/button>/);
      assert.equal(anchors(c).length, 0);
    }
  });

  it("[#186 RD-04] a valid https URL makes the claim control a safe link to exactly that URL", () => {
    const c = card(render({ url: URL_OK }));
    const a = anchors(c).find((x) => x.includes('data-testid="card-claim"')) ?? "";
    assert.ok(a.includes(`href="${URL_OK}"`));
    assert.match(a, /rel="[^"]*noopener[^"]*"/);
    assert.ok(text(c).includes("Claim this Drop — $25"));
    assert.doesNotMatch(c, /Opening soon/);
  });

  it("[#186 RD-05] malformed and http payment URLs render Opening soon with no anchor to the value", () => {
    for (const url of ["not a url", "pay.example.test/x", "http://pay.example.test/x", "javascript:alert(1)", " https://pay.example.test/x"]) {
      const html = render({ url });
      assert.match(card(html), /Opening soon/);
      assert.equal(anchors(card(html)).length, 0, url);
      assert.ok(!html.includes(`href="${url}"`), url);
    }
  });

  it("[#186 RD-06] after Thu Dec 17 2026 8:00 PM Chicago the card is ended; before it is not", () => {
    const after = render({ url: URL_OK, now: AFTER });
    assert.ok(text(card(after)).includes("This Drop has ended"));
    assert.equal(anchors(card(after)).length, 0);
    assert.doesNotMatch(card(after), /<button/);
    assert.ok(!after.includes('data-testid="sticky-claim"'));
    const before = render({ url: URL_OK, now: BEFORE });
    assert.ok(!text(card(before)).includes("This Drop has ended"));
    assert.ok(anchors(card(before)).some((a) => a.includes(URL_OK)));
  });

  it("[#186 RD-07] with no featured Drop the zero-live state shows exact copy and no card, claim or form", () => {
    const html = render({ featured: null, url: URL_OK });
    const t = text(html);
    assert.equal(ZERO_LIVE_HEADING, "Next Drop coming soon");
    assert.ok(t.includes("Next Drop coming soon"));
    assert.ok(t.includes("Drops will appear here when a restaurant release is live. Nothing is listed until it's real."));
    assert.equal(ZERO_LIVE_COPY, "Drops will appear here when a restaurant release is live. Nothing is listed until it's real.");
    assert.ok(!html.includes("featured-card"));
    assert.doesNotMatch(html, /card-claim|bar-claim|sticky-claim|<form|<input|<button/);
  });

  it("[#186 RD-13] title, description and robots keep the UC-370 values", () => {
    assert.equal(metadata.title, "HelloDrop — Limited Food Drops Near You");
    assert.equal(metadata.description, "Discover limited-batch food drops from local restaurants. Prepaid orders. Fresh pickup.");
    assert.equal(metadata.robots, "index, follow");
  });

  it("[#186 RD-14] header logo lockup, footer promise and STOP text render unchanged", () => {
    const html = render();
    assert.match(html, /<a href="\/" aria-label="HelloDrop"/);
    assert.ok(html.includes('data-testid="logo-icon"'));
    assert.equal(PROMISE, "Limited quantities. Prepaid orders. Fresh pickup.");
    assert.ok(text(html).includes("Limited quantities. Prepaid orders. Fresh pickup."));
    assert.ok(text(html).includes("Text alerts are opt-in. Reply STOP at any time to opt out."));
  });

  it("[#186 RD-15] hero H1, How Drops Work steps in order and restaurant heading are exact", () => {
    const html = render();
    assert.equal(HERO_TAGLINE, "Great food. Limited drops. Gone fast.");
    assert.match(html, /<h1[^>]*>Great food\. Limited drops\. Gone fast\.<\/h1>/);
    const steps = [...html.matchAll(/data-testid="step-title"[^>]*>([^<]*)</g)].map((m) => m[1]);
    assert.deepEqual(steps, ["Claim this Drop", "Prepay", "Pick up with your QR"]);
    assert.match(html, /<h2[^>]*>Know what to sell before you cook<\/h2>/);
  });

  it("[#186 RD-16] no mailto, support address, email input, /studio link or 'Secure This Drop'", () => {
    for (const html of [render(), render({ url: URL_OK }), render({ featured: null })]) {
      assert.doesNotMatch(html, /mailto:|support@/i);
      assert.doesNotMatch(html, /<input|<form|type="email"/);
      assert.ok(!anchors(html).some((a) => /href="[^"]*\/studio/.test(a)));
      assert.ok(!html.toLowerCase().includes("secure this drop"));
    }
  });

  it("[#186 RD-17] DM Sans, #000, #fff and #F93A25 on the claim control and logo; muted text is at least 4.5:1", () => {
    const html = render({ url: URL_OK });
    assert.match(html, /font-family:&#x27;DM Sans&#x27;, system-ui, sans-serif|font-family:'DM Sans'/);
    assert.equal(SHELL_BG, "#000");
    assert.equal(SHELL_TEXT, "#fff");
    assert.equal(ACCENT, "#F93A25");
    assert.match(html, /background:#000;color:#fff/);
    const a = anchors(html).find((x) => x.includes("card-claim")) ?? "";
    assert.match(a, /background:#F93A25/);
    assert.ok(html.includes('fill="#F93A25"'));
    assert.equal(SHELL_MUTED, "#b3b3b3");
    assert.ok(ratio("#b3b3b3", "#000000") >= 4.5);
  });
});
