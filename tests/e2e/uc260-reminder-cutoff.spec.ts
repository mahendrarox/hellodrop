import { test, expect } from "./fixtures/drop-clock";
import { END, origin, paths } from "./fixtures/instants";
import { reminderPhone } from "./reminder-phone";

const api = "/api/reminders";
const scope = "drop:fuzzys-taco-shop-drop-1";

test("[#354 RD-02] [#354 RD-03] direct API writes only before cutoff, idempotently", async ({request},info) => {
  for (const offset of [1,2,3]) {
    const url = origin(offset)+api;
    const count = async () => (await (await request.get(url)).json()).count;
    const before = await count();
    const data = {scope, phone:reminderPhone(info,0), consent:true};
    for (let attempt = 0; attempt < 2; attempt++) {
      const r = await request.post(url,{data,headers:{"X-Test-Now":String(END-1)}});
      expect(r.status()).toBe(offset === 1 ? 200 : 410);
      expect(await r.json()).toEqual(offset === 1 ? {ok:true} : {ok:false,error:"This Drop has ended."});
    }
    expect(await count()).toBe(before + (offset === 1 ? 1 : 0));
  }
});

for (const path of paths.slice(0,2)) {
  test(`[#354 RD-01] [#354 RD-03] ${path} expires an open sheet on a real 410`, async ({page, request},info) => {
    const expired = origin(2)+api;
    const count = async () => (await (await request.get(expired)).json()).count;
    const before = await count();
    // Forward the submitted body unchanged to the managed exact-cutoff server.
    await page.route("**/api/reminders", async route => {
      const response = await route.fetch({url:expired});
      await route.fulfill({response});
    });
    await page.goto(path);
    await page.getByRole("button",{name:/Remind me/}).click();
    const sheet = page.getByTestId("remind-sheet");
    await sheet.locator("input[name=phone]").fill(reminderPhone(info,1));
    await sheet.locator("input[name=consent]").check();
    const result = page.waitForResponse(r => r.url().endsWith(api) && r.request().method() === "POST");
    await sheet.getByRole("button",{name:"Save my reminder"}).click();
    expect((await result).status()).toBe(410);
    await expect(page.locator(".hd-pill")).toContainText("ENDED");
    await expect(sheet).toHaveCount(0);
    await expect(page.getByTestId("remind-me")).toHaveCount(0);
    await expect(page.getByTestId("droplist-join")).toBeVisible();
    expect(await count()).toBe(before);
    await page.goto(origin(3)+path);
    await expect(page.locator("[data-clock-ready=true]")).toHaveCount(1);
    await expect(page.getByTestId("remind-me")).toHaveCount(0);
    await page.getByRole("button",{name:/Join DropList/}).click();
    await expect(page.getByTestId("droplist-sheet")).toBeVisible();
  });
}
