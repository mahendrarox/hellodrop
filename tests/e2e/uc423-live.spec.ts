import {localClaimDeadline} from "../../lib/feed/window";
import {expect,test} from "@playwright/test";
import {FIXTURE_NOW} from "../../lib/feed/fixtures";

test("[#423 RD-01] [#423 RD-02] [#423 RD-03] D-16 D-45 D-17 T-3 T-5 T-8 T-72 48-hour boundary and reduced motion",async({page})=>{
  await page.emulateMedia({reducedMotion:"reduce"});
  expect(localClaimDeadline(Date.parse("2026-12-18T19:00:00Z"),"America/New_York")).toBe("Fri 2 PM");
  const now=new Date("2026-12-16T16:00:00Z");await page.clock.install({time:now});
  await page.clock.pauseAt(new Date(now.getTime()+1000));
  await page.goto("/prosper/saffron-table/biryani?via=marco");
  const card=page.locator('[data-active=true]');
  const long=card.getByRole("status",{name:/Live\. Closes Fri/});
  await expect(long).toBeVisible();
  await expect(card.getByTestId("p1a-action")).toHaveCSS("-webkit-text-fill-color","rgb(255, 255, 255)");
  await page.clock.fastForward(Date.parse("2026-12-18T19:00:00Z")-FIXTURE_NOW-48*3600000);
  await page.evaluate(()=>window.dispatchEvent(new Event("pageshow")));
  await expect(long).toBeVisible();
  await page.clock.fastForward(1000);
  const timer=card.getByRole("timer");
  await expect(timer.locator("b")).toHaveText(["47","59","59"]);
  expect(await timer.locator(".drop-live").evaluate(el=>getComputedStyle(el,"::before").animationName)).toBe("none");
  await page.emulateMedia({reducedMotion:"no-preference"});
  expect(await timer.locator(".drop-live").evaluate(el=>getComputedStyle(el,"::before").animationName)).toBe("drop-live-light");
  await page.clock.fastForward(48*3600000-60000);
  await expect(timer).toHaveAccessibleName("Live. Closes in 59 seconds");
});
