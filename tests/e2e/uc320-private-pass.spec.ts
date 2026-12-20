import {expect,test} from "@playwright/test";
test("[#320 RD-02] X-1 X-5 X-24 T-34 synthetic single pass mobile and desktop",async({page})=>{
  await page.goto("/pass-preview");
  await expect(page).toHaveURL(/\/pass-preview\/[0-9a-f]{64}$/);
  await expect(page.getByText("Sample pass · no payment or pickup")).toBeVisible();
  await expect(page.getByTestId("logo-lockup")).toBeVisible();
  await expect(page.getByRole("heading",{name:"Family Biryani"})).toBeVisible();
  await expect(page.getByText("Restaurant pickup",{exact:true})).toBeVisible();
  await expect(page.getByText("Already paid. Show this pass at the counter.")).toBeVisible();
  await expect(page.getByRole("img",{name:"Pickup pass QR code"})).toHaveAttribute("src",/^data:image\/png;base64,/);
  await expect(page.getByText("$50.00")).toBeVisible();
  await expect(page.locator("body")).not.toContainText(/@example|\+1202555/);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  const link=page.url();
  const context=await page.context().browser()!.newContext();
  try{
    const other=await context.newPage();
    await other.goto(link);
    await expect(other.getByRole("heading",{name:"Family Biryani"})).toBeVisible();
    await expect(other.locator("main article")).toHaveCount(1);
    const res=await other.goto(new URL("/pass-preview/"+"a".repeat(64),link).href);
    expect(res?.status()).toBe(404);
    await expect(other.getByRole("heading",{name:"Family Biryani"})).toHaveCount(0);
  }finally{await context.close();}
});
