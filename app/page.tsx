export const metadata = {
  title: "HelloDrop — Limited Food Drops Near You",
  description: "Discover limited-batch food drops from local restaurants. Prepaid orders. Fresh pickup.",
  robots: "index, follow",
};

import { SiteShell } from "./site-shell";
import { HomeSections } from "./home-sections";

/** Customer homepage: static Concept C layout (UC-371). No drop data; the empty state is a later PR (UC-374). */
export default function Home() {
  return (
    <SiteShell>
      <HomeSections />
    </SiteShell>
  );
}
