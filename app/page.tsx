import { serverNow } from "../lib/time/server-clock";
// Evaluate the release cutoff for this request, including the first HTML paint.
export const dynamic = "force-dynamic";

export const metadata = {
  title: "HelloDrop — Limited Food Drops Near You",
  description: "Discover limited-batch food drops from local restaurants. Prepaid orders. Fresh pickup.",
  robots: "index, follow",
  alternates: { canonical: "https://www.hellodrop.ai/" },
  openGraph: {
    title: "HelloDrop — Limited Food Drops Near You",
    description: "Discover limited-batch food drops from local restaurants. Prepaid orders. Fresh pickup.",
    url: "https://www.hellodrop.ai/",
    siteName: "HelloDrop",
    type: "website",
  },
};

import { SiteShell } from "./site-shell";
import { HomeSections } from "./home-sections";

/** UC-374: public release calendar, independent of Studio drafts. */
export default function Home() {
  return (
    <SiteShell>
      <HomeSections serverNow={serverNow()} />
    </SiteShell>
  );
}

