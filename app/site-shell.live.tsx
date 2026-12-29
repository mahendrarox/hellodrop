import {brandRed} from "../lib/brand";
import type { ReactNode } from "react";
import { LogoLockup } from "./logo-lockup";
import { ScrollState } from "./scroll-state";

export const ACCENT = brandRed;
export const SHELL_BG = "#000";
export const SHELL_TEXT = "#fff";
/** Small-label / footer grey on the black shell (about 9:1; floor is 4.5:1). */
export const SHELL_MUTED = "#b3b3b3";
export const PROMISE = "Limited quantities. Prepaid orders. Fresh pickup.";

/** Customer-facing brand shell: fixed top bar (Issues #205/#218: hello DROP lockup alone, no duplicate wordmark), main, footer. No drop data. */
export function SiteShell({ children }: { children?: ReactNode }) {
  return (
    <div className="hd-site" style={{ minHeight: "100vh", display: "flex", flexDirection: "column", background: SHELL_BG, color: SHELL_TEXT, fontFamily: "'DM Sans', system-ui, sans-serif" }}>
      <header>
        <div className="hd-header-inner">
          <a href="/" aria-label="HelloDrop" data-testid="home-link" className="hd-logo-link">
            <LogoLockup />
          </a>
        </div>
        <ScrollState threshold={60} />
      </header>
      <main style={{ flex: 1, padding: "0 16px" }}>{children}</main>
      <footer>
        <div className="hd-foot">
          <span role="img" aria-label="HelloDrop" className="hd-foot-mark" data-testid="footer-wordmark">hello<b>DROP</b></span>
          <nav aria-label="Footer">
            <a href="/for-restaurants">For restaurants</a>
            <a href="/terms">Terms</a>
            <a href="/privacy">Privacy</a>
          </nav>
        </div>
        <p data-testid="footer-promise" style={{ margin: "12px 0 0", textAlign: "center" }}>{PROMISE}</p>
      </footer>
    </div>
  );
}
