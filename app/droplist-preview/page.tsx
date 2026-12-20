import { notFound } from "next/navigation";
import { stagingPreviewAllowed } from "../../lib/feed/preview";
import { DropListPreview } from "./preview";
export const dynamic = "force-dynamic";
export const metadata = { title: "HelloDrop · DropList preview", robots: { index: false, follow: false } };
export default function Page() {
  if (!stagingPreviewAllowed(process.env)) notFound();
  return <DropListPreview />;
}
