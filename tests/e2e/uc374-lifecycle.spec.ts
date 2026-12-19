import { test, expect } from "@playwright/test";
import { END, origin, paths, UPCOMING } from "./fixtures/instants";

for (const delta of [-1, 0, 1]) {
  test(`[#352 RD-02] server HTML and hydrated cards at cutoff ${delta} ms`, async ({page, request}) => {
    await page.clock.setFixedTime(END + delta);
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
