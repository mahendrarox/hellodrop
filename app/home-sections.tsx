import { Calendar } from "./release";
import "./home.css";

export const HERO_SUB = "Local meals. Prepaid pickup. No app.";
export const HERO_SUPPORT = HERO_SUB;
export const STEPS = [
  { title: "Choose a Drop", body: "Pick a limited Food Drop before it sells out.", icon: "M4 7h16l-1.5 12h-13zM9 7a3 3 0 0 1 6 0" },
  { title: "Prepay online", body: "Pay ahead, so the restaurant cooks against confirmed demand.", icon: "M3 6h18v12H3zM3 10h18M7 15h3" },
  { title: "Pick up at the counter", body: "For Drop #1, give your name and phone number at the counter.", icon: "M12 21s-6-5.5-6-10a6 6 0 0 1 12 0c0 4.5-6 10-6 10zM12 11.5a1.5 1.5 0 1 0 0-.01" },
] as const;
export const RESTAURANT_HEADING = "Know what to sell before you cook";
export const RESTAURANT_COPY =
  "HelloDrop brings restaurants prepaid orders they would not otherwise have received — limited Food Drops, claimed and paid before production starts.";

export function HomeSections({ serverNow = 0 }: { serverNow?: number }) {
  return (
    <>
      <style>{`a:focus-visible{outline:3px solid #fff;outline-offset:3px}`}</style>
      <div className="hd-lead">
      <section data-testid="hero" aria-label="Introduction">
        <div className="hd-eyebrow"><i aria-hidden="true" />North Texas</div>
        <h1 data-testid="hero-title">Great food. <br />Limited Drops. <br /><span>Gone fast.</span></h1>
        <p data-testid="hero-support">{HERO_SUB}</p>
      </section>
      <section id="release-calendar" data-testid="release-calendar" aria-label="Upcoming Drop">
        <Calendar serverNow={serverNow} />
      </section>
      </div>
      <div className="hd-strip" data-testid="upcoming-strip"><strong>Upcoming Drops</strong><span>New dates coming soon</span></div>
      <section id="how-drops-work" data-testid="how-drops-work" aria-labelledby="how-h">
        <h2 id="how-h">How Drops Work</h2>
        <ol>
          {STEPS.map((s) => (
            <li key={s.title} data-testid="step">
              <svg aria-hidden="true" data-testid="step-icon" viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="#e5321d" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={s.icon} /></svg>
              <h3 data-testid="step-title">{s.title}</h3>
              <p data-testid="step-body">{s.body}</p>
            </li>
          ))}
        </ol>
      </section>
      <section id="restaurants" data-testid="restaurants" aria-labelledby="rest-h">
        <div className="hd-twin">
          <div className="hd-twin-card" data-testid="for-restaurants-card">
            <strong className="hd-label">For restaurants</strong>
            <h2 id="rest-h">{RESTAURANT_HEADING}</h2>
            <p data-testid="restaurant-copy">{RESTAURANT_COPY}</p>
            <a className="hd-twin-link" href="/for-restaurants">Partner with us</a>
          </div>
          <div className="hd-twin-card" data-testid="for-creators-card">
            <strong className="hd-label">For creators</strong>
            <strong className="hd-twin-h">Bring Drops to your neighborhood</strong>
            <p>A creator program is on the way. Nothing to sign up for yet.</p>
            <span className="hd-twin-soon">Coming soon</span>
          </div>
        </div>
      </section>
    </>
  );
}
