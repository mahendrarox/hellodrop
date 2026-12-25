import {test,expect} from "@playwright/test";

test("[#417 RD-01] [#417 RD-02] [#417 RD-03] D-17 D-18 D-45 T-01 T-02 T-03 Back soon hides both claim timers",async({page})=>{
  await page.goto("/prosper/brick-ember/pizza");
  const slide=page.locator('[data-active="true"]');
  await expect(slide.getByTestId("p1a-action")).toHaveText("Back soon");
  await expect(slide.getByRole("timer")).toHaveCount(0);
  await slide.getByTestId("p1a-quiet").click();
  const dialog=page.getByRole("dialog");
  await expect(dialog.getByTestId("p1b-action")).toHaveText("Back soon");
  await expect(dialog.getByRole("timer")).toHaveCount(0);
});

test("[#417 RD-01] D-17 T-01 invite mode keeps live Back soon feed and Details free of urgency",async({page})=>{
  await page.goto("/prosper/saffron-table/biryani");
  const slide=page.locator('[data-active="true"]');
  await expect(slide.getByTestId("p1a-action")).toHaveText("Back soon");
  await expect(slide.getByRole("timer")).toHaveCount(0);
  await slide.getByTestId("p1a-quiet").click();
  await expect(page.getByRole("dialog").getByRole("timer")).toHaveCount(0);
});
