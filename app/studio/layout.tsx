import {requireStageRole} from "../../lib/simulation/page-access";
import type { ReactNode } from "react";

export const metadata = {
  title: "HelloDrop Studio",
  description: "HelloDrop Studio",
  robots: { index: false, follow: false },
};

/**
 * Studio is the operator surface: kept out of search indexes.
 * Routing separation is NOT authentication or access control.
 * The private staging gate applies only to the dedicated delivery build.
 * Production Studio authentication remains a separate requirement.
 */
export default async function StudioLayout({ children }: { children: ReactNode }) {
  await requireStageRole("studio");
  return <>{children}</>;
}
