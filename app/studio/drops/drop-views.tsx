"use client";
import { resolveApprovedVideo, VIDEO_REF_RE } from "../../../lib/hunter/llm-draft";
import { gateLabel } from "../../../lib/drops/gates";
import { type Drop, PICKUP_TIMEZONE_LABEL, formatCents, savingCents, servingLabel } from "../../../lib/drops/drop";

/** A stored approved-video identifier is resolved to its playable asset; an uploaded data URL plays as is; an unresolvable identifier plays nothing. */
function playable(ref: string): string | null { return VIDEO_REF_RE.test(ref) ? resolveApprovedVideo(ref) : ref; }
/** An unset price (0) is labelled, never shown as $0.00. */
const money = (c: number) => (c > 0 ? formatCents(c) : "not set");

/** UC-206: serves pill on the hero photo/video. No BUNDLE badge, ever. */
export function Hero({ drop }: { drop: Drop }) {
  return (
    <div data-testid="hero" style={{ position: "relative", height: 120, background: "#ddd", borderRadius: 8 }}>
      {drop.mediaUrl && drop.mediaKind === "video" && playable(drop.mediaUrl) && <video data-testid="hero-media" src={playable(drop.mediaUrl)!} muted playsInline controls style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: 8 }} />}
      {drop.mediaUrl && drop.mediaKind === "photo" && <img data-testid="hero-media" src={drop.mediaUrl} alt={drop.dishName} style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: 8 }} />}
      <span data-testid="serves-pill" style={{ position: "absolute", left: 8, bottom: 8, background: "#000", color: "#fff", borderRadius: 999, padding: "4px 10px", fontSize: 13, fontWeight: 600 }}>
        {servingLabel(drop)}
      </span>
    </div>
  );
}

/** Selling price, the genuine regular price as the singles reference, and the real saving. Never a percentage. */
export function Pricing({ drop }: { drop: Drop }) {
  const saving = savingCents(drop);
  return (
    <div data-testid="pricing">
      <div data-testid="price-selling" style={{ fontWeight: 700 }}>Drop price {money(drop.priceCents)}</div>
      <div data-testid="price-regular">Regular menu price {money(drop.regularPriceCents)}</div>
      {saving > 0 && <div data-testid="price-saving">You save {formatCents(saving)}</div>}
      <div data-testid="max-qty">Limited to {drop.maxQty}</div>
    </div>
  );
}

/** Pickup window and order cutoff, with the timezone; nothing shown until a window is set. */
export function Timing({ drop }: { drop: Drop }) {
  if (!drop.pickupDate) return null;
  return (
    <div data-testid="timing">
      <div data-testid="timing-window">Pickup {drop.pickupDate} {drop.pickupStart}–{drop.pickupEnd} ({PICKUP_TIMEZONE_LABEL})</div>
      {drop.cutoffDate && <div data-testid="timing-cutoff">Order by {drop.cutoffDate} {drop.cutoffTime}</div>}
    </div>
  );
}

export function DropCard({ drop }: { drop: Drop }) {
  return (
    <article data-testid="drop-card" style={{ background: "#fff", border: "1px solid #ddd", borderRadius: 12, padding: 12, marginBottom: 12 }}>
      <Hero drop={drop} />
      <h2 style={{ fontSize: 18, margin: "8px 0 2px" }}>{drop.dishName}</h2>
      <div style={{ color: "#555", fontSize: 14 }}>{drop.restaurant}</div>
      <div data-testid="card-serving" style={{ fontSize: 14, fontWeight: 600 }}>{servingLabel(drop)}</div>
      <Pricing drop={drop} />
      <Timing drop={drop} />
      <div style={{ fontSize: 13, color: "#777" }}>Unpublished draft</div>
    </article>
  );
}

export function DropReview({ drop }: { drop: Drop }) {
  return (
    <section data-testid="drop-review" style={{ background: "#fff", border: "1px solid #ddd", borderRadius: 12, padding: 12, marginBottom: 12 }}>
      <Hero drop={drop} />
      <h2 style={{ fontSize: 18, margin: "8px 0 2px" }}>Review: {drop.dishName}</h2>
      <p data-testid="review-description" style={{ margin: "4px 0" }}>{drop.description}</p>
      {drop.offerCopy && <p data-testid="review-offer-copy" style={{ margin: "4px 0", fontWeight: 600 }}>{drop.offerCopy}</p>}
      <div>Portion: <span data-testid="review-portion">{drop.portion}</span></div>
      <div data-testid="review-serving" style={{ fontWeight: 600 }}>{servingLabel(drop)}</div>
      <Pricing drop={drop} />
      <Timing drop={drop} />
      <div data-testid="review-fulfillment">Fulfillment: {drop.fulfillment_mode}</div>
      <div data-testid="confirmation-state">
        {!drop.restaurantConfirmed && !drop.rejection && drop.confirmationVoided ? "Confirmation voided: portion, serves, price, quantity, offer wording or timing changed" : gateLabel(drop)}
      </div>
    </section>
  );
}

export function CustomerDrop({ drop }: { drop: Drop }) {
  return (
    <main data-testid="customer-page" style={{ maxWidth: 480, margin: "0 auto", padding: 16 }}>
      <Hero drop={drop} />
      <h1 style={{ fontSize: 24, margin: "8px 0 2px" }}>{drop.dishName}</h1>
      <div style={{ color: "#555" }}>{drop.restaurant}</div>
      <div data-testid="customer-serving" style={{ fontWeight: 600, margin: "6px 0" }}>{servingLabel(drop)}</div>
      <p data-testid="customer-description">{drop.description}</p>
      {drop.offerCopy && <p data-testid="customer-offer-copy" style={{ fontWeight: 600 }}>{drop.offerCopy}</p>}
      <Pricing drop={drop} />
      <div>Portion: {drop.portion}</div>
    </main>
  );
}
