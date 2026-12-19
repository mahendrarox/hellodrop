import { notFound } from "next/navigation";
import { rehearsalAllowed, rehearsalSchema } from "../../../lib/rehearsal/schema";
import { DemandPreview } from "./preview";
export const dynamic = "force-dynamic";
export const metadata = { title: "HelloDrop · Demand rehearsal", robots: { index: false, follow: false } };
export default function DemandPage() {
  if (!rehearsalAllowed(process.env)) notFound();
  return <DemandPreview schema={rehearsalSchema()} />;
}
