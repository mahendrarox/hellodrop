import { Calendar } from "./release";
import "./home.css";

export const HERO_SUPPORT = "Limited, prepaid Food Drops from local restaurants. When they're gone, they're gone.";
export const STEPS = [
  { title: "Claim this Drop", body: "Pick a limited Food Drop before it sells out." },
  { title: "Prepay", body: "Pay ahead, so the restaurant cooks against confirmed demand." },
  { title: "Pick up at the counter", body: "For Drop #1, give your name and phone number at the counter." },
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
        <div className="hd-badge">North Texas · Restaurant Drops</div>
        <h1 data-testid="hero-title">Great food. Limited drops. <span>Gone fast.</span></h1>
        <p data-testid="hero-support">{HERO_SUPPORT}</p>
        <strong className="hd-note">Local restaurants. Limited batches. No app required.</strong>
      </section>
      <section id="release-calendar" data-testid="release-calendar" aria-labelledby="release-calendar-h">
        <h2 id="release-calendar-h">Release calendar</h2>
        <Calendar serverNow={serverNow} />
      </section>
      </div>
      <section id="how-drops-work" data-testid="how-drops-work" aria-labelledby="how-h">
        <h2 id="how-h">How Drops Work</h2>
        <ol>
          {STEPS.map((s, i) => (
            <li key={s.title} data-testid="step">
              <span aria-hidden="true">Step {i + 1}</span>
              <h3 data-testid="step-title">{s.title}</h3>
              <p data-testid="step-body">{s.body}</p>
            </li>
          ))}
        </ol>
      </section>
      <section id="restaurants" data-testid="restaurants" aria-labelledby="rest-h">
        <strong className="hd-label">For restaurants</strong>
        <h2 id="rest-h">{RESTAURANT_HEADING}</h2>
        <p data-testid="restaurant-copy">{RESTAURANT_COPY}</p>
      </section>
    </>
  );
}
