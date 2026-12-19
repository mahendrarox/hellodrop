"use client";

import { useSelectedLayoutSegment } from "next/navigation";

// A stalled remote stylesheet blocks hydration, including the local database
// loader. Both staging entry points use system fonts and need no third party.
export function FontLinks() {
  const segment = useSelectedLayoutSegment();
  if (segment === "p1a-preview" || segment === "rehearsal" || segment === "creator-preview") return null;
  return (
    <>
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;600;700;800&display=swap" rel="stylesheet" />
    </>
  );
}
