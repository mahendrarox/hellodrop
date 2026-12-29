import {brandStyle} from "../lib/brand";
import "./brand.css";
import { FontLinks } from "./font-links";
import type { ReactNode } from "react";

export const metadata = {
  metadataBase: new URL("https://www.hellodrop.ai"),
  title: "HelloDrop",
  description: "HelloDrop: limited, prepaid food Drops you pick up.",
  openGraph: {
    siteName: "HelloDrop",
    type: "website",
    title: "HelloDrop",
    description: "HelloDrop: limited, prepaid food Drops you pick up.",
  },
  twitter: { card: "summary" },
};

/** Mobile-first by default: the viewport meta is the one non-negotiable. */
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" style={brandStyle as React.CSSProperties}>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <FontLinks />
      </head>
      <body style={{ margin: 0, fontFamily: "'DM Sans', system-ui, sans-serif" }}>{children}</body>
    </html>
  );
}
