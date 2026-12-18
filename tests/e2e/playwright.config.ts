import { defineConfig, devices } from "@playwright/test";
import { resolve, join } from "node:path";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";

// Reporter output paths in a Playwright config resolve relative to the
// CONFIG file (tests/e2e/), not the repo root — so left relative, the
// JSON report lands where the RTM does not look and coverage silently
// reads as "no test results" after a perfectly good run.
//
// The JSON report also gets its OWN folder, separate from the HTML one:
// the HTML reporter CLEARS its output folder when it writes, which
// deletes a results.json that an earlier reporter put there. Two
// folders, no shared ownership, nothing to race.
const ROOT_DIR = resolve(__dirname, "../..");
const REPORT_DIR = resolve(ROOT_DIR, "playwright-report");
const RESULTS_DIR = resolve(ROOT_DIR, "playwright-results");

/**
 * Mobile-first by construction.
 *
 * The default project is a phone with touch enabled. Desktop runs second
 * and is explicitly the secondary surface — ordering here mirrors the
 * product rule that everything is a phone first (§22, §50).
 */
const PORT = Number(process.env.PORT || 3000);
const BASE_URL = process.env.E2E_BASE_URL || `http://127.0.0.1:${PORT}`;
// Each managed server gets its own test-only files, never an existing server\'s state.
const STORE_DIR = mkdtempSync(join(tmpdir(), "hellodrop-e2e-"));

export default defineConfig({
  testDir: ".",
  testMatch: /uc\d{3}.*\.spec\.ts$/,
  // The signup suites assert exact before/after global counts against one server.
  // Run all cases serially until those stores have true per-test isolation.
  // Preserve every assertion and both browser projects; no retries/skip changes.
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  // The JSON report is what the RTM reads to tell a test that PASSED
  // from one that merely exists. Always emitted, CI or not.
  reporter: [
    ["list"],
    ["json", { outputFile: resolve(RESULTS_DIR, "results.json") }],
    ...(process.env.CI
      ? [["html", { open: "never", outputFolder: REPORT_DIR }] as const, ["github"] as const]
      : []),
  ],
  timeout: 30_000,
  expect: { timeout: 5_000 },
  use: {
    baseURL: BASE_URL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    // PRIMARY — phone, touch.
    { name: "mobile-chromium", use: { ...devices["Pixel 7"] } },
    // SECONDARY — desktop.
    { name: "desktop-chromium", use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: {
    command: "npm run build && npm run start",
    url: BASE_URL,
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      // The E2E server runs as staging, with a test Stripe key and SMS
      // off. If any guard refused, the server would not boot and the
      // suite would fail here rather than silently test an unsafe build.
      ALERTS_FILE: join(STORE_DIR, "alerts.jsonl"),
      DROPLIST_FILE: join(STORE_DIR, "droplist.json"),
      REMINDERS_FILE: join(STORE_DIR, "reminders.json"),
      DEALSPRO_ENV: "staging",
      LIVE_PAYMENTS: "off",
      CLAIMS_PAUSED: "off",
      NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: "https://pay.example.invalid/f1a",
      STRIPE_SECRET_KEY: "sk_test_e2e_placeholder",
      NEXT_PUBLIC_SUPABASE_URL: "https://stagingprojectref.supabase.co",
      // Compiles the claim page's test seam in for this e2e server only; a shipped build leaves it out (RD-55).
      NEXT_PUBLIC_CLAIM_TEST_SEAM: "1",
      DEALSPRO_PRODUCTION_SUPABASE_REF: "productionprojref",
    },
  },
});
