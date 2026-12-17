import type { TestInfo } from "@playwright/test";

/** Disjoint fictional 555-0100–0199 numbers for the shared test-only reminder
 * store. Each write/refusal gets a slot; project and retry/repeat attempts
 * cannot accidentally hit an idempotent record from a previous case. */
export function reminderPhone(info: TestInfo, slot: 0 | 1 | 2 | 3 | 4 | 5 | 6): string {
  const project = info.project.name === "mobile-chromium" ? 0
    : info.project.name === "desktop-chromium" ? 1 : -1;
  const attempt = info.repeatEachIndex * (info.project.retries + 1) + info.retry;
  if (project < 0 || attempt < 0 || attempt >= 6) {
    throw new Error("Reminder fixture allocation exhausted; assign a new test-only slot.");
  }
  const n = slot * 12 + project * 6 + attempt;
  return `(214) 555-01${String(n).padStart(2, "0")}`;
}
