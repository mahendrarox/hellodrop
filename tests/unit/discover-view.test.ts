import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { loadShortlist, parseShortlist, safeUrl } from "../../lib/discover/shortlist-file";
import { DiscoverList } from "../../app/studio/discover/discover-list";

const file = readFileSync("data/scout/frisco-indian-shortlist.md", "utf8");
const data = loadShortlist();
const fileRows = file.split("\n").filter((l) => /^\| \d+ \|/.test(l));

describe("Discover data", () => {
  it("[#29 RD-01] every shortlist row becomes an entry, in rank order", () => {
    assert.equal(data.entries.length, fileRows.length);
    assert.deepEqual(data.entries.map((e) => e.rank), fileRows.map((_, i) => i + 1));
  });
  it("[#29 RD-06] names, ratings and review volumes equal the file", () => {
    fileRows.forEach((row, i) => {
      const c = row.split("|").map((s) => s.trim());
      assert.equal(data.entries[i].name, c[2]);
      assert.equal(data.entries[i].rating.text, c[4].split(" ")[0]);
      assert.equal(data.entries[i].reviews.text, c[5].split(" ")[0]);
    });
  });
  it("[#29 RD-02] each entry has cuisine, takeout evidence, reason and a source on every fact", () => {
    for (const e of data.entries) {
      assert.ok(e.name && e.cuisine && e.takeoutFit);
      assert.ok(e.takeoutEvidence.length > 0 && e.reasons.length > 0);
      for (const f of [e.rating, e.reviews, ...e.takeoutEvidence, ...e.redFlags, ...e.reasons]) {
        assert.ok(f.url, `${e.name}: "${f.text}" has no url`);
      }
    }
  });
  it("[#29 RD-03] the ranking rule is read from the file", () => {
    assert.match(data.rankingRule, /no red flags first/);
  });
  it("[#29 RD-09] empty or missing source URLs become plain text, not links", () => {
    const md = "| 1 | A | Indian | 4.0 ([source]()) | 5 | Yes: ok ([source](javascript:alert(1))) | None found | why |";
    const d = parseShortlist(md);
    assert.equal(d.entries[0].rating.url, null);
    assert.equal(d.entries[0].takeoutEvidence[0].url, null);
    const html = renderToStaticMarkup(createElement(DiscoverList, { entries: d.entries }));
    assert.doesNotMatch(html, /<a /);
    assert.match(html, /No red flags/);
    assert.equal(safeUrl("https://x.test/a"), "https://x.test/a");
  });
  it("[#29 RD-10] markup in the file is escaped, never injected", () => {
    const md = "| 1 | <script>alert(1)</script> | Indian | 4.0 ([source](https://x.test)) | 5 ([source](https://x.test)) | Yes: <img src=x onerror=1> ([source](https://x.test)) | None found | **bold** ([source](https://x.test/\"onclick=\"x)) |";
    const d = parseShortlist(md);
    const html = renderToStaticMarkup(createElement(DiscoverList, { entries: d.entries }));
    assert.doesNotMatch(html, /<script>|<img/);
    assert.match(html, /&lt;script&gt;/);
    assert.doesNotMatch(html, /onclick="/);
  });
});
