import type { ReactNode } from "react";
import { LogoIcon } from "./logo-icon";
import { ScrollState } from "./scroll-state";

export const ACCENT = "#F93A25";
export const SHELL_BG = "#000";
export const SHELL_TEXT = "#fff";
/** Small-label / footer grey on the black shell (about 9:1; floor is 4.5:1). */
export const SHELL_MUTED = "#b3b3b3";
export const PROMISE = "Limited quantities. Prepaid orders. Fresh pickup.";

/** Customer-facing brand shell: fixed top bar (Issue #205), main, footer. No drop data. */
export function SiteShell({ children }: { children?: ReactNode }) {
  return (
    <div className="hd-site" style={{ minHeight: "100vh", display: "flex", flexDirection: "column", background: SHELL_BG, color: SHELL_TEXT, fontFamily: "'DM Sans', system-ui, sans-serif" }}>
      <header>
        <div className="hd-header-inner">
          <a href="/" aria-label="HelloDrop" data-testid="home-link" className="hd-logo-link">
            <LogoIcon size={44} className="hd-logo-icon" />
            <span data-testid="wordmark" className="hd-wordmark"><span data-testid="logo-hello" className="hd-wordmark-hello">Hello</span><span data-testid="logo-drop" className="hd-wordmark-drop">Drop</span></span>
          </a>
          <a href="#release-calendar" className="hd-cta">Release calendar</a>
        </div>
        <ScrollState threshold={60} />
      </header>
      <main style={{ flex: 1, padding: "0 16px" }}>{children}</main>
      <footer style={{ padding: 16, fontSize: 14, color: SHELL_MUTED }}>
        <p data-testid="footer-promise" style={{ margin: "0 0 8px" }}>{PROMISE}</p>
        <p data-testid="footer-optin" style={{ margin: 0 }}>Text alerts are opt-in. Reply STOP at any time to opt out.</p>
      </footer>
    </div>
  );
}
