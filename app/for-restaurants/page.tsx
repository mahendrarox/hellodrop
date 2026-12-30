import {stagingEnabled} from "../../lib/env/staging-switch";
import { SiteShell } from "../site-shell";
import "../home.css";
import "../r/[slug]/restaurant.css";

/** Restaurant landing page (Issue #232). Static, honest: no testimonials,
 *  counts, food photos, or signup form until intake is real. */
export const metadata = {
  title: "HelloDrop for Restaurants — Know What to Sell Before You Cook",
  description:
    "HelloDrop is the AI partner that fills a restaurant's slow hours with prepaid customers — exclusive, limited bundle Drops at real menu prices, never discounts.",
  alternates: { canonical: "https://www.hellodrop.ai/for-restaurants" },
  openGraph: {
    title: "HelloDrop for Restaurants — Know What to Sell Before You Cook",
    description:
      "HelloDrop is the AI partner that fills a restaurant's slow hours with prepaid customers — exclusive, limited bundle Drops at real menu prices, never discounts.",
    url: "https://www.hellodrop.ai/for-restaurants",
    siteName: "HelloDrop",
    type: "website",
  },
};

const STEPS = [
  ["1. We propose a Drop", "Our Hunter studies your menu and neighborhood demand, then proposes a limited bundle — dish, price, quantity and pickup window — with the evidence behind it."],
  ["2. You approve it", "Nothing publishes without you. You set the quantity cap and the window, so your kitchen only ever cooks what it can handle."],
  ["3. Customers prepay", "The Drop sells as a limited release. Every order is prepaid before pickup — no no-show risk on the meals you prepared."],
  ["4. They pick up, you get paid", "Customers give their name and phone number at the counter. You keep the customer relationship; we bring you orders you would not otherwise have received."],
] as const;

const STAGING_STEPS = [
  ["1. We propose a Drop", "Our Hunter studies your menu and neighborhood demand, then proposes a limited bundle — dish, price, quantity and pickup or dine-in window — with the evidence behind it."],
  ["2. You approve it", "Nothing publishes without you. You set the quantity cap and the window, so your kitchen only ever cooks what it can handle."],
  ["3. Customers prepay", "The Drop sells as a limited release. Every order is prepaid before they arrive — no no-show risk on the meals you prepared."],
  ["4. They pick up or dine in, you get paid", "Customers give their name and phone number at the counter. You keep the customer relationship; we bring you orders you would not otherwise have received."],
] as const;

export default function ForRestaurantsPage() {
  return (
    <SiteShell ctaHref="/#never-miss">
      <section className="hd-restaurant" data-testid="for-restaurants">
        <p className="hd-restaurant-kicker">For restaurants</p>
        <h1>Know what to sell before you cook.</h1>
        <p className="hd-restaurant-address" style={{ maxWidth: "62ch", lineHeight: 1.6 }}>
          HelloDrop is your AI partner: we market for you, bring you new
          customers, and bring AI capabilities to your restaurant. A Drop is
          an exclusive, limited bundle at real menu prices — never a
          discount, never cheap stuff.
        </p>
        <div className="hd-restaurant-actions">
          <a href="/d/fuzzys-taco-shop-drop-1">See a live Drop</a>
          <a href="/r/fuzzys-taco-shop">See a restaurant storefront</a>
        </div>
      </section>
      <section className="hd-restaurant-how" aria-labelledby="how-drop-h">
        <h2 id="how-drop-h">How a Drop works</h2>
        {(stagingEnabled(process.env) ? STAGING_STEPS : STEPS).map(([title, body]) => (
          <p key={title} style={{ marginBottom: 16 }}>
            <strong style={{ color: "#fff" }}>{title}.</strong> {body}
          </p>
        ))}
        <p style={{ marginTop: 24 }}>
          No upfront cost to run your first Drop. We earn a simple fee on
          Drop sales, agreed with you before anything launches — if the
          Drop does not sell, you do not pay for marketing that did not work.
        </p>
      </section>
    </SiteShell>
  );
}
