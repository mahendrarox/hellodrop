import type { ReactNode } from "react";

export const ACCENT = "#F93A25";
export const SHELL_BG = "#000";
export const SHELL_TEXT = "#fff";
/** Small-label / footer grey on the black shell (about 9:1; floor is 4.5:1). */
export const SHELL_MUTED = "#b3b3b3";
export const PROMISE = "Every Drop is finite, prepaid, and picked up.";
export const SUPPORT_EMAIL = "support@hellodrop.ai";

/** Customer-facing brand shell: header, main, footer. No drop data. */
export function SiteShell({ children }: { children?: ReactNode }) {
  return (
    <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column", background: SHELL_BG, color: SHELL_TEXT, fontFamily: "'DM Sans', system-ui, sans-serif" }}>
      <header style={{ padding: "16px" }}>
        <div data-testid="wordmark" style={{ fontSize: 24, fontWeight: 700 }}>
          <span data-testid="wordmark-hello" style={{ color: SHELL_TEXT }}>Hello</span>
          <span data-testid="wordmark-drop" style={{ color: ACCENT }}>Drop</span>
        </div>
      </header>
      <main style={{ flex: 1, padding: "0 16px" }}>{children}</main>
      <footer style={{ padding: 16, fontSize: 14, color: SHELL_MUTED }}>
        <p data-testid="footer-promise" style={{ margin: "0 0 8px" }}>{PROMISE}</p>
        <p data-testid="footer-optin" style={{ margin: "0 0 8px" }}>Text alerts are opt-in. Reply STOP at any time to opt out.</p>
        <p style={{ margin: 0 }}>
          <a data-testid="footer-support" href={`mailto:${SUPPORT_EMAIL}`} style={{ color: SHELL_MUTED }}>Support</a>
        </p>
      </footer>
    </div>
  );
}
