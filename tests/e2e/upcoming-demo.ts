import type { Page } from "@playwright/test";

// Only tests of the legacy upcoming card use this clock. The Dec 17 offer
// is intentionally expired on a real browser. Leave timers running for layout.
export async function upcomingDemo(page: Page) {
  await page.clock.setFixedTime(Date.parse("2026-12-13T15:00:00Z"));
}
