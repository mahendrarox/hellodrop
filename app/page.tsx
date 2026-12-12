export const metadata = {
  title: "HelloDrop — Limited Food Drops Near You",
  description: "Discover limited-batch food drops from local restaurants. Prepaid orders. Fresh pickup.",
  robots: "index, follow",
};

// Read at request time so setting the variable and redeploying is the whole go-live step.
export const dynamic = "force-dynamic";

import { SiteShell } from "./site-shell";
import { HomeSections } from "./home-sections";
import { DROP_1, PAYMENT_URL_ENV } from "../lib/home/featured-drop";

/** Customer homepage: Concept C layout with the Drop #1 listing (UC-374). Render-only external payment link. */
export default function Home() {
  // Computed key: deliberately not a build-time inlined literal.
  const paymentUrl = process.env[PAYMENT_URL_ENV];
  return (
    <SiteShell>
      <HomeSections featured={DROP_1} paymentUrl={paymentUrl} now={new Date()} />
    </SiteShell>
  );
}
