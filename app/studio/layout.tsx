import type { ReactNode } from "react";

export const metadata = {
  title: "HelloDrop Studio",
  description: "HelloDrop Studio",
  robots: { index: false, follow: false },
};

/**
 * Studio is the operator surface: kept out of search indexes.
 * Routing separation is NOT authentication or access control: /studio is only a different path, anyone can open it.
 * Studio authentication remains a separate requirement.
 */
export default function StudioLayout({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
