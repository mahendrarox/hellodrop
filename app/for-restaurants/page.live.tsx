import { SiteShell } from "../site-shell.live";
import "../home.css";
import "../r/[slug]/restaurant.css";

/** Restaurant landing page (Issue #232). Static, honest: no testimonials,
 *  counts, food photos, or signup form until intake is real. */
export const metadata = {
  title: "HelloDrop for Restaurants — Know What to Sell Before You Cook",
  description:
    "How HelloDrop plans limited food Drops with local restaurants.",
  alternates: { canonical: "https://www.hellodrop.ai/for-restaurants" },
  openGraph: {
    title: "HelloDrop for Restaurants — Know What to Sell Before You Cook",
    description:
      "How HelloDrop plans limited food Drops with local restaurants.",
    url: "https://www.hellodrop.ai/for-restaurants",
    siteName: "HelloDrop",
    type: "website",
  },
};

const STEPS = [
  ["1. We propose a Drop", "We work with you on the dish, price, quantity and pickup window."],
  ["2. You approve it", "Nothing publishes without you. You set the quantity cap and the window, so your kitchen only ever cooks what it can handle."],
  ["3. Customers prepay", "Once a Drop opens, customers will be able to pay ahead for pickup."],
  ["4. They pick up, you get paid", "Your staff will confirm each pickup using the customer’s pass."],
] as const;

export default function ForRestaurantsPage() {
  return (
    <SiteShell>
      <section className="hd-restaurant" data-testid="for-restaurants">
        <p className="hd-restaurant-kicker">For restaurants</p>
        <h1>Know what to sell before you cook.</h1>
        <p className="hd-restaurant-address" style={{ maxWidth: "62ch", lineHeight: 1.6 }}>
          We are preparing our first local food Drops. Each participating restaurant will confirm its offer and pickup window before customers can order.
        </p>
      </section>
      <section className="hd-restaurant-how" aria-labelledby="how-drop-h">
        <h2 id="how-drop-h">How a Drop works</h2>
        {STEPS.map(([title, body]) => (
          <p key={title} style={{ marginBottom: 16 }}>
            <strong style={{ color: "#fff" }}>{title}.</strong> {body}
          </p>
        ))}

      </section>
    </SiteShell>
  );
}
