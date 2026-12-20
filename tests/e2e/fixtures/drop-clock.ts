import { test as base } from "@playwright/test";
import { UPCOMING } from "./instants";
export { expect, type Page, type APIRequestContext } from "@playwright/test";

export const test = base.extend({
  page: async ({ page }, use) => {
    await page.clock.setFixedTime(Date.parse(UPCOMING));
    await use(page);
  },
});
