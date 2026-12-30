import {studioMarket} from "../lib/drops/market";
import {stagingEnabled} from "../lib/env/staging-switch";
import {AlertProvider,AlertCorner} from "./alerts/forms";
import {generalCopy} from "../lib/alerts/placement";
import {alertVisitor} from "../lib/alerts/staging";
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

export function stagingMarketEnabled() {
  return stagingEnabled(process.env) && studioMarket();
}

/** Customer-facing brand shell: fixed top bar (Issues #205/#218: hello DROP lockup alone, no duplicate wordmark), main, footer. No drop data. */
export async function SiteShell({ children, ctaHref = "#never-miss" }: { children?: ReactNode; ctaHref?: string }) {
  const visitor=stagingMarketEnabled()?await alertVisitor():null;
  return (
    <div className="hd-site" style={{ minHeight: "100vh", display: "flex", flexDirection: "column", background: SHELL_BG, color: SHELL_TEXT, fontFamily: "'DM Sans', system-ui, sans-serif" }}>
      <header>
        <div className="hd-header-inner">
          <a href="/" aria-label="HelloDrop" data-testid="home-link" className="hd-logo-link">
            <LogoLockup />
          </a>
          {visitor?<AlertProvider {...visitor}><AlertCorner/></AlertProvider>:<a href={ctaHref} className="hd-cta">
            <svg aria-hidden="true" className="hd-cta-bell" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>
            Get Drop Alerts
            <svg aria-hidden="true" className="hd-cta-menu" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>
          </a>}
        </div>
        <ScrollState threshold={60} />
      </header>
      <main style={{ flex: 1, padding: "0 16px" }}>{children}</main>
      <footer>
        <div className="hd-foot">
          {visitor
            ? <a href="/" aria-label="HelloDrop" className="hd-foot-mark" data-testid="footer-wordmark">hello<b>DROP</b></a>
            : <span role="img" aria-label="HelloDrop" className="hd-foot-mark" data-testid="footer-wordmark">hello<b>DROP</b></span>}
          <nav aria-label="Footer">
            <a href="/for-restaurants">For restaurants</a>
            {!visitor&&<><a href="/r/fuzzys-taco-shop">Fuzzy&apos;s Taco Shop</a>
            <a href="/d/fuzzys-taco-shop-drop-1">Drop #1</a></>}
            <a href="/terms">Terms</a>
            <a href="/privacy">Privacy</a>
          </nav>
          <span data-testid="footer-optin" className="hd-foot-stop">Text STOP to opt out.</span>
        </div>
        <p data-testid="footer-promise" style={{ margin: "12px 0 0", textAlign: "center" }}>{visitor?generalCopy.promise:PROMISE}</p>
      </footer>
    </div>
  );
}
