import {test,expect} from "@playwright/test";
test("[#322 RD-02] R-14 R-16 T-80 T-81 T-85 sample statement and reconciled retry",async({page})=>{
  await page.goto("/settlement-preview");
  await expect(page.getByText("$170.00")).toBeVisible();
  await expect(page.getByText("-$30.00")).toBeVisible();
  await expect(page.getByRole("button",{name:"Retry sample transfer"})).toHaveCount(0);
  await page.getByRole("button",{name:"Reconcile sample transfer"}).click();
  await expect(page.getByText(/Provider confirmed no money moved/)).toBeVisible();
  await page.getByRole("button",{name:"Retry sample transfer"}).click();
  await expect(page.getByText("Reference · SIM-1212")).toBeVisible();
  await page.getByRole("button",{name:/Dec 19/}).click();
  await expect(page.getByText("-$21.25")).toBeVisible();
  await expect(page.getByText("$191.25")).toBeVisible();
  await page.getByRole("button",{name:/Dec 12/}).click();
  await expect(page.getByText("Sample transfer recorded once.")).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test("[#322 RD-01] [#322 RD-03] O-12 O-16 T-40 test alert and locked payment status",async({page})=>{
  await page.goto("/settlement-preview");
  await expect(page.getByText(/Staging simulation/)).toBeVisible();
  await page.getByRole("button",{name:"Simulate failed job"}).click();
  await expect(page.getByText("Test admin received simulated SMS and email.")).toBeVisible();
  await expect(page.getByText(/Live payments off/)).toBeVisible();
  await expect(page.getByRole("button",{name:"Simulate failed job"})).toBeDisabled();
});
