import { notFound } from "next/navigation";
import { stagingPreviewAllowed } from "../../../lib/feed/preview";
import { rehearsalAllowed } from "../../../lib/rehearsal/schema";
import { CreatorPreview } from "../preview";
export const dynamic = "force-dynamic";
export const metadata = { title: "HelloDrop · Creator preview", robots: { index: false, follow: false } };
export default async function Page({ params }: { params: Promise<{ link?: string[] }> }) {
  if (!stagingPreviewAllowed(process.env)) notFound();
  // Next may encode a leading @ in optional catch-all parameters.
  const path = ((await params).link?.join("/") ?? "").replace(/^%40/, "@");
  if (!["", "@marco", "@marco/taco-family-box"].includes(path)) notFound();
  return <CreatorPreview landing={path} rehearsal={rehearsalAllowed(process.env)} />;
}
