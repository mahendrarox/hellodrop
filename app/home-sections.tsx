import {brandRed} from "../lib/brand";
import { Calendar } from "./release";
import { getDrop1Media } from "../lib/drops/drop1-media.server";
import { AlertsPanel } from "./alerts-panel";
import "./home.css";

export const HERO_SUB = "Local meals. Prepaid pickup. No app.";
export const HERO_SUPPORT = HERO_SUB;
export const STEPS = [
  { title: "Choose a Drop", body: "Pick a limited Food Drop from a local restaurant.", icon: "M3 9V6h18v3a3 3 0 0 0 0 6v3H3v-3a3 3 0 0 0 0-6zM14 6v12" },
  { title: "Prepay online", body: "Pay ahead, so the restaurant can cook for the confirmed demand.", icon: "M3 6h18v12H3zM3 10h18M7 15h3" },
  { title: "Pick up at the counter", body: "Give your name and phone number at the restaurant.", icon: "M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2" },
] as const;
export const RESTAURANT_HEADING = "For restaurants";
export const RESTAURANT_COPY = "Run limited Drops, fill orders fast, and reach more local customers.";
export const CREATOR_HEADING = "For creators";
export const CREATOR_COPY = "Share Drops with your audience and help bring great local food to more people.";

export function HomeSections({ serverNow = 0 }: { serverNow?: number }) {
  return (
    <>
      <style>{`a:focus-visible{outline:3px solid #fff;outline-offset:3px}`}</style>
      <div className="hd-lead">
      <section data-testid="hero" aria-label="Introduction">
        <div className="hd-eyebrow"><svg className="hd-pin" data-testid="hero-pin" aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill={brandRed}><path d="M12 22s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12zm0-9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z"/></svg>North Texas</div>
        <h1 data-testid="hero-title">Great food. <br className="hd-br-wide" />Limited Drops. <br /><span>Gone fast.</span></h1>
        <p data-testid="hero-support">{HERO_SUB}</p>
      </section>
      <section id="release-calendar" data-testid="release-calendar" aria-label="Featured Drop">
        <Calendar serverNow={serverNow} droplist remind media={getDrop1Media()} />
      </section>
      </div>
      <AlertsPanel />
      <section id="how-drops-work" data-testid="how-drops-work" aria-labelledby="how-h">
        <h2 id="how-h">How Drops work</h2>
        <ol>
          {STEPS.map((s) => (
            <li key={s.title} data-testid="step">
              <svg aria-hidden="true" data-testid="step-icon" viewBox="0 0 24 24" width="48" height="48" fill="none" stroke={brandRed} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={s.icon} /></svg>
              <h3 data-testid="step-title">{s.title}</h3>
              <p data-testid="step-body">{s.body}</p>
            </li>
          ))}
        </ol>
        <div className="hd-strip" data-testid="upcoming-strip"><strong>Upcoming Drops</strong><span>New dates coming soon</span></div>
      </section>
      <section id="restaurants" data-testid="restaurants" aria-labelledby="rest-h">
        <div className="hd-twin">
          <div className="hd-twin-card" data-testid="for-restaurants-card">
            <h2 id="rest-h" className="hd-twin-h">{RESTAURANT_HEADING}</h2>
            <p data-testid="restaurant-copy">{RESTAURANT_COPY}</p>
            <a className="hd-twin-link" href="/for-restaurants">Partner with us →</a>
          </div>
          <div className="hd-twin-card" data-testid="for-creators-card">
            <h2 className="hd-twin-h">{CREATOR_HEADING}</h2>
            <p data-testid="creator-copy">{CREATOR_COPY}</p>
            <span className="hd-twin-soon">Coming soon</span>
          </div>
        </div>
      </section>
    </>
  );
}
