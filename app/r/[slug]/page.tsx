import { serverNow } from "../../../lib/time/server-clock";
import { notFound } from "next/navigation";
import { SiteShell } from "../../site-shell";
import { Calendar } from "../../release";
import { getDrop1Media } from "../../../lib/drops/drop1-media.server";
import "../../home.css";
import "./restaurant.css";

/** Permanent restaurant storefront (§74). Static: one real restaurant today.
 *  No DropList/First Access surface for Drop #1 (UC-852 exclusion). */
const RESTAURANTS = {
  "fuzzys-taco-shop": {
    name: "Fuzzy's Taco Shop",
    address: "13881 Midway Rd Ste 105, Farmers Branch, TX 75244",
    phoneDisplay: "(972) 677-7047",
    phoneHref: "tel:+19726777047",
    hours: [
      "Sun 8 AM–9 PM",
      "Mon/Wed 7 AM–9 PM",
      "Tue/Thu/Fri/Sat 7 AM–10 PM",
    ],
  },
} as const;

export function generateStaticParams() {
  return Object.keys(RESTAURANTS).map((slug) => ({ slug }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const r = RESTAURANTS[slug as keyof typeof RESTAURANTS];
  if (!r) return { title: "HelloDrop" };
  return {
    title: `${r.name} on HelloDrop`,
    description: `Limited, prepaid Food Drops from ${r.name}, ${r.address}.`,
    alternates: { canonical: `https://www.hellodrop.ai/r/${slug}` },
    openGraph: {
      title: `${r.name} on HelloDrop`,
      description: `Limited, prepaid Food Drops from ${r.name}, ${r.address}.`,
      url: `https://www.hellodrop.ai/r/${slug}`,
      siteName: "HelloDrop",
      type: "website",
    },
  };
}

export default async function RestaurantPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const r = RESTAURANTS[slug as keyof typeof RESTAURANTS];
  if (!r) notFound();
  const directions = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${r.name}, ${r.address}`)}`;
  return (
    <SiteShell>
      <section className="hd-restaurant" data-testid="restaurant-storefront">
        <p className="hd-restaurant-kicker">Farmers Branch · Restaurant Drops</p>
        <h1>{r.name}</h1>
        <p className="hd-restaurant-address">{r.address}</p>
        <div className="hd-restaurant-actions">
          <a href={directions} target="_blank" rel="noopener noreferrer" data-testid="directions-link">Get directions</a>
          <a href={r.phoneHref} data-testid="phone-link">{r.phoneDisplay}</a>
        </div>
        <div className="hd-restaurant-hours" data-testid="restaurant-hours">
          <h2>Hours</h2>
          <ul>
            {r.hours.map((h) => <li key={h}>{h}</li>)}
          </ul>
        </div>
      </section>
      <section id="release-calendar" data-testid="release-calendar" aria-labelledby="release-calendar-h" className="hd-restaurant-drop">
        <h2 id="release-calendar-h">Current Drop</h2>
        <Calendar serverNow={serverNow()} media={getDrop1Media()} />
      </section>
      <section className="hd-restaurant-how">
        <h2>How pickup works</h2>
        <p>Claim and prepay before the Drop sells out, then give your name and phone number at the counter during the pickup window. Your meal is made for you — no-shows are not refunded.</p>
      </section>
    </SiteShell>
  );
}
