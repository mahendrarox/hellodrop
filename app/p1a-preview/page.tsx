import type { Metadata } from "next";
import { cookies } from "next/headers";
import { AREA_COOKIE,areaKey } from "../../lib/feed/sheets";
import { notFound,redirect } from "next/navigation";
import { fixtureKey,fixtureView } from "../../lib/feed/fixtures";
import { wholeDollars } from "../../lib/feed/face";
import { previewSettings,stagingPreviewAllowed } from "../../lib/feed/preview";
import { FixtureFeed } from "./face";

// Internal, staging-only target of the root preview rewrite. Never cached or
// indexed as a real offer, and never publishes a payment destination.
export const dynamic="force-dynamic";
type Props={searchParams:Promise<{p1a?:string|string[];fixture?:string|string[]}>};
async function getFixture({searchParams}:Props) {
  if(!stagingPreviewAllowed(process.env))notFound();
  const q=await searchParams;
  const selected=q.fixture??q.p1a;
  if(selected==="area-last")redirect("/?p1a="+(areaKey((await cookies()).get(AREA_COOKIE)?.value)??"area-frisco"));
  const key=fixtureKey(selected);
  if(!key)notFound();
  return key;
}
export async function generateMetadata(props:Props):Promise<Metadata> {
  const key=await getFixture(props);
  const view=fixtureView(key);
  const slide=view.snapshot.slides[view.index];
  const {run}=slide.drops.find(d=>d.drop.id===view.selectedDrop)!;
  const title=run.name+" at "+slide.restaurant.name;
  const description=wholeDollars(run.price_cents)+". Limited batch.";
  return {title,description,robots:{index:false,follow:false},openGraph:{title,description,images:[{url:run.poster_url.replace(/\.webp$/,"-og.jpg"),width:1200,height:630,alt:run.name}]}};
}
export default async function Preview(props:Props) {
  const fixture=await getFixture(props);
  return <FixtureFeed key={fixture} fixture={fixture} settings={previewSettings(process.env)}/>;
}
