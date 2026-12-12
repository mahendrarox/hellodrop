import type { ReactNode } from "react";

export const metadata = {
  title: "HelloDrop Studio",
  description: "HelloDrop Studio",
  robots: { index: false, follow: false },
};

/** Studio is the operator surface: kept out of search indexes. */
export default function StudioLayout({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
