import { ACCENT, SHELL_MUTED } from "./site-shell";

/** UC-371: static Concept C homepage sections. Render-only; no Drop data, no storage, no media. */
export const HERO_TAGLINE = "Great food. Limited drops. Gone fast.";
export const HERO_SUPPORT = "Limited, prepaid Food Drops from local restaurants. When they're gone, they're gone.";
export const CALENDAR_PLACEHOLDER = "Drops will appear here when a restaurant release is live. Nothing is listed until it's real.";
export const STEPS = [
  { title: "Claim this Drop", body: "Pick a limited Food Drop before it sells out." },
  { title: "Prepay", body: "Pay ahead, so the restaurant cooks against confirmed demand." },
  { title: "Pick up with your QR", body: "Show your QR code at pickup during the Drop window." },
] as const;
export const RESTAURANT_HEADING = "Know what to sell before you cook";
export const RESTAURANT_COPY =
  "HelloDrop brings restaurants prepaid orders they would not otherwise have received — limited Food Drops, claimed and paid before production starts.";

const section = { padding: "32px 0", borderTop: "1px solid #333", maxWidth: 720, overflowWrap: "anywhere" as const };
const h2 = { fontSize: 28, margin: "0 0 12px" };
const body = { fontSize: 18, lineHeight: 1.5, margin: 0 };
const anchor = {
  display: "inline-flex", alignItems: "center", justifyContent: "center", minHeight: 44, minWidth: 44,
  padding: "0 16px", color: "#fff", border: `2px solid ${ACCENT}`, borderRadius: 8, textDecoration: "none", fontWeight: 600,
};

export function HomeSections() {
  return (
    <>
      <style>{`a:focus-visible{outline:3px solid #fff;outline-offset:3px}`}</style>
      <section data-testid="hero" aria-label="Introduction" style={{ padding: "40px 0 32px", maxWidth: 720, overflowWrap: "anywhere" }}>
        <h1 data-testid="hero-title" style={{ fontSize: "clamp(36px, 9vw, 64px)", lineHeight: 1.05, margin: "0 0 16px" }}>{HERO_TAGLINE}</h1>
        <p data-testid="hero-support" style={{ ...body, color: SHELL_MUTED, marginBottom: 24 }}>{HERO_SUPPORT}</p>
        <nav aria-label="On this page" style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
          <a href="#release-calendar" style={anchor}>Release calendar</a>
          <a href="#how-drops-work" style={anchor}>How Drops Work</a>
          <a href="#restaurants" style={anchor}>For restaurants</a>
        </nav>
      </section>
      <section id="release-calendar" data-testid="release-calendar" aria-labelledby="release-calendar-h" style={section}>
        <h2 id="release-calendar-h" style={h2}>Release calendar</h2>
        <p data-testid="calendar-placeholder" style={{ ...body, color: SHELL_MUTED }}>{CALENDAR_PLACEHOLDER}</p>
      </section>
      <section id="how-drops-work" data-testid="how-drops-work" aria-labelledby="how-h" style={section}>
        <h2 id="how-h" style={h2}>How Drops Work</h2>
        <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 20 }}>
          {STEPS.map((s, i) => (
            <li key={s.title} data-testid="step">
              <span aria-hidden="true" style={{ color: ACCENT, fontWeight: 700 }}>Step {i + 1}</span>
              <h3 data-testid="step-title" style={{ fontSize: 22, margin: "4px 0" }}>{s.title}</h3>
              <p data-testid="step-body" style={{ ...body, color: SHELL_MUTED }}>{s.body}</p>
            </li>
          ))}
        </ol>
      </section>
      <section id="restaurants" data-testid="restaurants" aria-labelledby="rest-h" style={{ ...section, marginBottom: 16 }}>
        <h2 id="rest-h" style={h2}>{RESTAURANT_HEADING}</h2>
        <p data-testid="restaurant-copy" style={{ ...body, color: SHELL_MUTED }}>{RESTAURANT_COPY}</p>
      </section>
    </>
  );
}
