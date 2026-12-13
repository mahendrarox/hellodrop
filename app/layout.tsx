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
    <html lang="en">
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;600;700;800&display=swap" rel="stylesheet" />
      </head>
      <body style={{ margin: 0, fontFamily: "'DM Sans', system-ui, sans-serif" }}>{children}</body>
    </html>
  );
}
