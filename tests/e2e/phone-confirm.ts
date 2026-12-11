import { expect, type Page } from "@playwright/test";

/**
 * Records a restaurant confirmation the only way Studio allows it: the operator logs a phone call with the caller's name.
 * A Drop must have been submitted to the restaurant first (UC-061), so a draft that was not is submitted here.
 */
export async function submitDraft(page: Page) {
  const submitted = page.getByTestId("submitted-state");
  if ((await submitted.textContent())?.startsWith("Not yet")) {
    await page.getByTestId("submit-review").click();
    await expect(submitted).toHaveText(/^Submitted/);
  }
}

export async function phoneConfirm(page: Page, caller = "Fuzzy Owner") {
  await submitDraft(page);
  await page.getByTestId("phone-caller").fill(caller);
  await page.getByTestId("log-phone").click();
}
