import {expect,test} from "@playwright/test";
test("[#321 RD-01] X-7 X-8 T-33 sample cashier scans and refuses duplicate",async({page})=>{
  await page.goto("/pass-preview");
  await expect(page.getByRole("img",{name:"Pickup pass QR code"})).toBeVisible();
  await expect(page.getByText("A1B2C3D4E5F6")).toBeVisible();
  const scannedLink=page.url();
  await page.goto("/cashier-preview");
  await expect(page.getByText("Cashier sample · no payment, refund or pickup")).toBeVisible();
  await page.getByLabel("Scan QR link or enter pass code").fill(scannedLink);
  await page.getByRole("button",{name:"Redeem pass"}).click();
  await expect(page.getByText("Redeemed successfully.")).toBeVisible();
  await expect(page.getByText("Used · collected")).toBeVisible();
  await page.getByRole("button",{name:"Redeem pass"}).click();
  await expect(page.getByText("Already used. Do not redeem again.")).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test("[#321 RD-03] X-14 T-36 sample can't fulfil invalidates redemption",async({page})=>{
  await page.goto("/cashier-preview");
  await page.getByRole("button",{name:"Can’t fulfil"}).click();
  await page.getByLabel("Reason").selectOption("wrong_item");
  await page.getByRole("button",{name:"Confirm sample full refund"}).click();
  await expect(page.getByText("Refund pending · invalid pass")).toBeVisible();
  await page.getByRole("button",{name:"Use sample code"}).click();
  await page.getByRole("button",{name:"Redeem pass"}).click();
  await expect(page.getByText("Refund pending. Do not redeem.")).toBeVisible();
});
