export const metadata = {
  title: "HelloDrop — Limited Food Drops Near You",
  description: "Discover limited-batch food drops from local restaurants. Prepaid orders. Fresh pickup.",
  robots: "index, follow",
};

import { SiteShell } from "./site-shell";

/** Customer homepage: brand shell only. No drop data (UC-370); layout and empty state are later PRs. */
export default function Home() {
  return <SiteShell />;
}
