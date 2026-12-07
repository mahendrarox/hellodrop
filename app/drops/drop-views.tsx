"use client";
import { type Drop, PICKUP_TIMEZONE_LABEL, formatCents, savingCents, servingLabel } from "../../lib/drops/drop";

/** UC-206: serves pill on the hero photo/video. No BUNDLE badge, ever. */
export function Hero({ drop }: { drop: Drop }) {
  return (
    <div data-testid="hero" style={{ position: "relative", height: 120, background: "#ddd", borderRadius: 8 }}>
      {drop.mediaUrl && drop.mediaKind === "video" && <video data-testid="hero-media" src={drop.mediaUrl} muted playsInline controls style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: 8 }} />}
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
      <div data-testid="price-selling" style={{ fontWeight: 700 }}>Drop price {formatCents(drop.priceCents)}</div>
      <div data-testid="price-regular">Regular menu price {formatCents(drop.regularPriceCents)}</div>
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
      <p style={{ margin: "4px 0" }}>{drop.description}</p>
      {drop.offerCopy && <p data-testid="review-offer-copy" style={{ margin: "4px 0" }}>{drop.offerCopy}</p>}
      <div>Portion: <span data-testid="review-portion">{drop.portion}</span></div>
      <div data-testid="review-serving" style={{ fontWeight: 600 }}>{servingLabel(drop)}</div>
      <Pricing drop={drop} />
      <Timing drop={drop} />
      <div data-testid="review-fulfillment">Fulfillment: {drop.fulfillment_mode}</div>
      <div data-testid="confirmation-state">
        {drop.restaurantConfirmed ? "Restaurant confirmed" : drop.confirmationVoided ? "Confirmation voided: portion, serves, price, quantity or timing changed" : "Not yet confirmed by restaurant"}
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
      <p>{drop.description}</p>
      {drop.offerCopy && <p data-testid="customer-offer-copy">{drop.offerCopy}</p>}
      <Pricing drop={drop} />
      <div>Portion: {drop.portion}</div>
    </main>
  );
}
