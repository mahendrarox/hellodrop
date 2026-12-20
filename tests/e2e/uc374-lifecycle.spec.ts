import { test, expect } from "@playwright/test";
import { END, origin, paths, UPCOMING } from "./fixtures/instants";

for (const delta of [-1, 0, 1]) {
  test(`[#352 RD-02] server HTML and hydrated cards at cutoff ${delta} ms`, async ({page, request}) => {
    await page.clock.install({time:END - 60000});
    await page.clock.pauseAt(END + delta);
    for (const path of paths) {
      const url = origin(delta+2) + path;
      const status = delta < 0 ? "UPCOMING" : "ENDED";
      const response = await request.get(url);
      expect(response.status()).toBe(200);
      const raw = (await response.text()).split("<script>self.__next_f")[0];
      expect(raw.replace(/<!-- -->/g, "")).toContain("DROP #01 · " + status);
      expect(raw.includes("This Drop has ended")).toBe(delta >= 0);
      await page.goto(url);
      await expect(page.locator("[data-clock-ready=true]")).toHaveCount(1);
      await expect(page.locator(".hd-pill")).toHaveText("DROP #01 · " + status);
      await expect(page.locator(".hd-row-cta .hd-action")).toHaveCount(delta < 0 ? 1 : 0);
      await expect(page.getByText("This Drop has ended", {exact:true})).toHaveCount(delta < 0 ? 0 : 1);
    }
  });
}

test("[#352 RD-01] [#352 RD-04] isolated upcoming contract ignores URL and headers", async ({request}) => {
  const r = await request.get("/?now=" + END, { headers: {"X-Test-Now": String(END)} });
  expect(r.ok()).toBe(true);
  expect((await r.text()).replace(/<!-- -->/g, "")).toContain("DROP #01 · UPCOMING");
  expect(Date.parse(UPCOMING)).toBeLessThan(END);
});

test("[#352 RD-03] open card expires, stays ended on resume and preserves DropList", async ({page}) => {
  await page.setViewportSize({width:390,height:560});
  await page.clock.install({time: END - 60000});
  await page.clock.pauseAt(END - 1000);
  await page.route("**/api/legacy-claim", route => route.fulfill({
    json:{href:null}, headers:{"x-hellodrop-server-ms":String(END - 1000)}
  }));
  await page.goto("/");
  await expect(page.getByRole("button",{name:"Remind me about this Drop"})).toBeVisible();
  await page.evaluate(() => scrollTo(0,document.body.scrollHeight));
  await expect(page.getByTestId("mobile-claim")).toBeVisible();
  await page.clock.runFor(1000);
  await expect(page.getByText("This Drop has ended",{exact:true})).toBeVisible();
  await page.evaluate(() => {
    window.dispatchEvent(new Event("pageshow"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(page.locator(".hd-action,.hd-bar")).toHaveCount(0);
  await expect(page.getByRole("button",{name:/Remind me/})).toHaveCount(0);
  await expect(page.getByTestId("droplist-join")).toBeVisible();
});

for (const delta of [-5,5]) {
  test(`[#353 RD-02] [#353 RD-03] server wins over ${delta} days of device skew`, async ({page}) => {
    await page.clock.setFixedTime(END + delta * 86400000);
    for (const path of paths) {
      await page.goto(delta > 0 ? path : origin(2)+path);
      await expect(page.locator("[data-clock-ready=true]")).toHaveCount(1);
      await expect(page.locator(".hd-pill")).toContainText(delta > 0 ? "UPCOMING" : "ENDED");
    }
  });
}

test("[#353 RD-02] [#353 RD-03] stale HTML, timeout and late allowed response fail closed", async ({page}) => {
  await page.clock.install({time:END-60000});
  await page.clock.pauseAt(END-30000);
  let mode = "enabled";
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const pay = "https://pay.example.invalid/enabled";
  await page.route("**/api/legacy-claim", async route => {
    const current = mode;
    if (current === "delay") await pending;
    await route.fulfill({json:{href:pay},headers:{
      "x-hellodrop-server-ms":String(current === "expired" ? END : END-30000)
    }});
  });
  const resume = async () => {
    const req = page.waitForRequest("**/api/legacy-claim");
    await page.evaluate(() => window.dispatchEvent(new Event("pageshow")));
    await req;
  };
  await page.goto("/");
  await expect(page.locator(".hd-row-cta a.hd-action")).toHaveAttribute("href",pay);
  mode = "delay";
  await resume();
  await page.clock.runFor(5001);
  await expect(page.locator("a.hd-action,[data-testid=remind-me]")).toHaveCount(0);
  mode = "expired";
  await resume();
  await expect(page.locator(".hd-pill")).toContainText("ENDED");
  release();
  await page.clock.runFor(11000);
  await expect(page.locator(".hd-action,.hd-bar,[data-testid=remind-me]")).toHaveCount(0);
  await expect(page.getByTestId("droplist-join")).toBeVisible();
  await page.reload();
  await expect(page.locator(".hd-pill")).toContainText("ENDED");
});

test("[#353 RD-03] delayed authority keeps the reminder slot stable during desktop scroll", async ({page}) => {
  await page.setViewportSize({width:1440,height:600});
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/legacy-claim", async route => {
    await pending;
    await route.continue();
  });
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const row = page.locator(".hd-row-cta");
  await expect(row.locator("[aria-hidden=true].hd-remind")).toHaveCount(1);
  await expect(page.getByRole("button",{name:/Remind me/})).toHaveCount(0);
  const height = await row.evaluate(el => el.getBoundingClientRect().height);
  await page.evaluate(() => scrollTo({top:800,behavior:"instant"}));
  expect(await page.evaluate(() => scrollY)).toBe(800);
  release();
  await expect(page.getByRole("button",{name:/Remind me/})).toBeVisible();
  expect(await row.evaluate(el => el.getBoundingClientRect().height)).toBe(height);
  expect(await page.evaluate(() => scrollY)).toBe(800);
});
