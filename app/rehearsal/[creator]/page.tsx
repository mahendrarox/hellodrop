import { notFound } from "next/navigation";
import { offerFor } from "../../../lib/rehearsal/offers";
import { feedTestAllowed, rehearsalAllowed, rehearsalSchema } from "../../../lib/rehearsal/schema";
import { Journey } from "../journey";
export const dynamic = "force-dynamic";
export const metadata = { title: "HelloDrop · Test pickup", robots: { index: false, follow: false } };
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ creator: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!rehearsalAllowed(process.env) || (await params).creator.replace(/^%40/, "@") !== "@marco") notFound();
  const query = await searchParams;
  const offer = offerFor(query.offer);
  if (query.offer !== undefined && (!offer || !feedTestAllowed(process.env))) notFound();
  return <Journey key={offer?.id ?? "legacy"} offer={offer} schema={rehearsalSchema()} />;
}
