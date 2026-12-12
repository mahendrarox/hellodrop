import { ACCENT, SHELL_MUTED } from "./site-shell";
import { LOGO_RED, DROPLET_PATH } from "./logo-icon";
import { ClaimControl } from "./claim-control";
import { ENDED_LABEL, claimState, type FeaturedDrop } from "../lib/home/featured-drop";

/** UC-371: static Concept C homepage sections. Render-only; no Drop data, no storage, no media. */
export const HERO_TAGLINE = "Great food. Limited drops. Gone fast.";
export const HERO_SUPPORT = "Limited, prepaid Food Drops from local restaurants. When they're gone, they're gone.";
export const ZERO_LIVE_HEADING = "Next Drop coming soon";
export const ZERO_LIVE_COPY = "Drops will appear here when a restaurant release is live. Nothing is listed until it's real.";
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

/** Branded photo slot: no bitmap, no text claiming a dish photo. Real photo drops into this slot later. */
function PhotoSlot() {
  return (
    <div data-testid="photo-slot" aria-hidden="true" style={{ background: "#000", border: "1px solid #333", borderRadius: 8, height: 160, display: "flex", alignItems: "center", justifyContent: "center", borderBottom: `4px solid ${ACCENT}` }}>
      <svg data-testid="photo-slot-mark" width={72} height={72} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
        <circle cx="32" cy="32" r="32" fill={LOGO_RED} />
        <path d={DROPLET_PATH} fill="#fff" />
      </svg>
    </div>
  );
}

function FeaturedCard({ drop, now, paymentUrl }: { drop: FeaturedDrop; now: Date; paymentUrl?: string }) {
  const state = claimState(now, paymentUrl);
  return (
    <article data-testid="featured-card" style={{ border: "1px solid #333", borderRadius: 12, padding: 16, display: "grid", gap: 12 }}>
      <PhotoSlot />
      <p data-testid="drop-eyebrow" style={{ ...body, color: ACCENT, fontWeight: 700 }}>{drop.eyebrow}</p>
      <h3 data-testid="drop-restaurant" style={{ fontSize: 24, margin: 0 }}>{drop.restaurant}</h3>
      <p data-testid="drop-dish" style={{ ...body, fontWeight: 600 }}>{drop.dish}</p>
      <p data-testid="drop-serves" style={{ ...body, color: SHELL_MUTED }}>{drop.serves}</p>
      <p data-testid="drop-when" style={body}>{drop.when}</p>
      <p data-testid="drop-where" style={body}>{drop.where}</p>
      <p style={{ ...body, display: "flex", gap: 12, alignItems: "baseline", flexWrap: "wrap" }}>
        <span data-testid="drop-price" style={{ fontSize: 28, fontWeight: 700 }}>{drop.price}</span>
        <span data-testid="drop-cap" style={{ color: SHELL_MUTED }}>{drop.cap}</span>
      </p>
      <p data-testid="drop-prepaid" style={{ ...body, color: SHELL_MUTED }}>{drop.prepaid}</p>
      <p data-testid="drop-noshow" style={{ ...body, color: SHELL_MUTED }}>{drop.noShow}</p>
      {state.kind === "ended" ? <p data-testid="drop-ended" style={{ ...body, fontWeight: 700 }}>{ENDED_LABEL}</p> : <ClaimControl state={state} testId="card-claim" />}
    </article>
  );
}

/** UC-568: mobile-only sticky claim bar. Pure CSS visibility; no media, no script. Absent when ended or zero-live. */
function StickyBar({ drop, now, paymentUrl }: { drop: FeaturedDrop; now: Date; paymentUrl?: string }) {
  const state = claimState(now, paymentUrl);
  if (state.kind === "ended") return null;
  return (
    <>
      <style>{`.sticky-claim{display:none}@media (max-width:767px){.sticky-claim{display:flex}footer{padding-bottom:calc(96px + env(safe-area-inset-bottom))!important}}`}</style>
      <div className="sticky-claim" data-testid="sticky-claim" style={{ position: "fixed", left: 0, right: 0, bottom: 0, zIndex: 10, alignItems: "center", justifyContent: "space-between", gap: 12, background: "#000", borderTop: "1px solid #333", padding: "12px 16px", paddingBottom: "calc(12px + env(safe-area-inset-bottom))" }}>
        <span data-testid="bar-price" style={{ fontSize: 24, fontWeight: 700 }}>{drop.price}</span>
        <ClaimControl state={state} testId="bar-claim" />
      </div>
    </>
  );
}

export function HomeSections({ featured, paymentUrl, now }: { featured: FeaturedDrop | null; paymentUrl?: string; now: Date }) {
  return (
    <>
      <style>{`a:focus-visible,button:focus-visible{outline:3px solid #fff;outline-offset:3px}`}</style>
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
        {featured ? (
          <FeaturedCard drop={featured} now={now} paymentUrl={paymentUrl} />
        ) : (
          <div data-testid="zero-live">
            <h3 data-testid="zero-live-heading" style={{ fontSize: 22, margin: "0 0 8px" }}>{ZERO_LIVE_HEADING}</h3>
            <p data-testid="zero-live-copy" style={{ ...body, color: SHELL_MUTED }}>{ZERO_LIVE_COPY}</p>
          </div>
        )}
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
      {featured ? <StickyBar drop={featured} now={now} paymentUrl={paymentUrl} /> : null}
    </>
  );
}
