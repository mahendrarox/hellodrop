export const metadata = {
  title: "HelloDrop — Limited Food Drops Near You",
  description: "Discover limited-batch food drops from local restaurants. Prepaid orders. Fresh pickup.",
  robots: "index, follow",
};

import { SiteShell } from "./site-shell";
import { HomeSections } from "./home-sections";

export const dynamic = "force-dynamic"; // the ended state must be decided per request

/** UC-374: public release calendar, independent of Studio drafts. */
export default function Home() {
  return (
    <SiteShell>
      <HomeSections serverNow={Date.now()} />
    </SiteShell>
  );
}

