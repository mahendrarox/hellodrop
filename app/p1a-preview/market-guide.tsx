import {brandRed} from "../../lib/brand";
import type { ReactNode } from "react";
import { LogoLockup } from "../logo-lockup";
import { ScrollState } from "../scroll-state";

import {generalCopy} from "../../lib/alerts/placement";
import {STEPS,RESTAURANT_HEADING,RESTAURANT_COPY,CREATOR_HEADING,CREATOR_COPY} from "../home-sections.live";
import {SHELL_BG,SHELL_TEXT} from "../site-shell.live";
import {studioMarket} from "../../lib/drops/market";
import "./market.css";

// www at 92822cae. Preserve the deployed footer and mobile introduction
// independently of unreleased changes to the public layout.
export function MarketGuide({hero,passes,signup,staging=false}:{signup?:ReactNode;hero?:ReactNode;passes?:ReactNode;staging?:boolean}){
  // The standalone market rehearsal bundle has no Node `process` global.
  // Keep the environment check server-safe without breaking that browser harness.
  const isStaging=staging||(typeof process!=="undefined"&&studioMarket(process.env));
  return (
    <div className="hd-site market-guide" style={{ minHeight: "100vh", display: "flex", flexDirection: "column", background: SHELL_BG, color: SHELL_TEXT, fontFamily: "'DM Sans', system-ui, sans-serif" }}>
      {!hero&&<header>
        <div className="hd-header-inner">
          <a href="/" aria-label="HelloDrop" data-testid="home-link" className="hd-logo-link">
            <LogoLockup />
          </a>
          {passes}
        </div>
        <ScrollState threshold={60} />
      </header>}
      <main style={{ flex: 1 }}>
      <style>{`a:focus-visible{outline:3px solid #fff;outline-offset:3px}`}</style>
      {!hero&&signup}
      {hero ?? <div className="market-intro">
      <section data-testid="hero" aria-label="Introduction">
        <div className="hd-eyebrow"><svg className="hd-pin" data-testid="hero-pin" aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill={brandRed}><path d="M12 22s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12zm0-9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z"/></svg>North Texas</div>
        <h1 data-testid="hero-title">Great food. <br className="hd-br-wide" />Limited Drops. <br /><span>Gone fast.</span></h1>
        <p data-testid="hero-support">{generalCopy.intro}</p>
      </section>
      <section id="release-calendar" data-testid="release-calendar" aria-label="Upcoming Drop">
        <a href="/passes">Bought in Instagram? Find your pass</a>
      </section>
      </div>}
      {hero&&signup}
      <section id="how-drops-work" data-testid="how-drops-work" aria-labelledby="how-h">
        <h2 id="how-h">How Drops work</h2>
        <ol>
          {STEPS.map((step,i) => {
            const s=i!==2?step:(isStaging?{...step,title:"Pick up or dine in",body:"Bring your pass during the restaurant's pickup or dine-in window."}:step);
            return (
            <li key={s.title} data-testid="step">
              <svg aria-hidden="true" data-testid="step-icon" viewBox="0 0 24 24" width="48" height="48" fill="none" stroke={brandRed} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={s.icon} /></svg>
              <h3 data-testid="step-title">{s.title}</h3>
              <p data-testid="step-body">{s.body}</p>
            </li>
          );})}
        </ol>
      </section>
      <section id="restaurants" data-testid="restaurants" aria-labelledby="rest-h">
        <div className="hd-twin">
          <div className="hd-twin-card" data-testid="for-restaurants-card">
            <h2 id="rest-h" className="hd-twin-h">{RESTAURANT_HEADING}</h2>
            <p data-testid="restaurant-copy">{RESTAURANT_COPY}</p>
            <a className="hd-twin-link" href="/for-restaurants">How it works for restaurants →</a>
          </div>
          <div className="hd-twin-card" data-testid="for-creators-card">
            <h2 className="hd-twin-h">{CREATOR_HEADING}</h2>
            <p data-testid="creator-copy">{CREATOR_COPY}</p>
            <span className="hd-twin-soon">Coming soon</span>
          </div>
        </div>
      </section>
      </main>
      <footer>
        <div className="hd-foot">
          <a href="/" aria-label="HelloDrop" className="hd-foot-mark" data-testid="footer-wordmark">hello<b>DROP</b></a>
          <nav aria-label="Footer">
            <a href="/passes">Find a pass from Instagram</a>
            <a href="/for-restaurants">For restaurants</a>
            <a href="/terms">Terms</a>
            <a href="/privacy">Privacy</a>
          </nav>
        </div>
        <p data-testid="footer-promise" style={{ margin: "12px 0 0", textAlign: "center" }}>{generalCopy.promise}</p>
      </footer>
    </div>
  );
}

