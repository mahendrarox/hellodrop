import { serverNow } from "../lib/time/server-clock";
import { SiteShell, stagingMarketEnabled } from "./site-shell";
import { HomeSections } from "./home-sections";
// Evaluate the release cutoff for this request, including the first HTML paint.
export const dynamic = "force-dynamic";

const description = stagingMarketEnabled()
  ? "Discover limited-batch food drops from local restaurants. Prepaid. Pick up or dine in."
  : "Discover limited-batch food drops from local restaurants. Prepaid orders. Fresh pickup.";
export const metadata = {
  title: "HelloDrop — Limited Food Drops Near You",
  description,
  robots: "index, follow",
  alternates: { canonical: "https://www.hellodrop.ai/" },
  openGraph: {
    title: "HelloDrop — Limited Food Drops Near You",
    description,
    url: "https://www.hellodrop.ai/",
    siteName: "HelloDrop",
    type: "website",
  },
};

/** UC-374: public release calendar, independent of Studio drafts. */
export default function Home() {
  return (
    <SiteShell>
      <HomeSections serverNow={serverNow()} />
    </SiteShell>
  );
}

