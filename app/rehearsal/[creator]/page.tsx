import { notFound } from "next/navigation";
import { rehearsalAllowed, rehearsalSchema } from "../../../lib/rehearsal/schema";
import { Journey } from "../journey";
export const dynamic = "force-dynamic";
export const metadata = { title: "HelloDrop · Test pickup", robots: { index: false, follow: false } };
export default async function Page({ params }: { params: Promise<{ creator: string }> }) {
  if (!rehearsalAllowed(process.env) || (await params).creator.replace(/^%40/, "@") !== "@marco") notFound();
  return <Journey schema={rehearsalSchema()} />;
}
