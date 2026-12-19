import { notFound,redirect } from "next/navigation";
import { stagingPreviewAllowed } from "../../lib/feed/preview";
export const dynamic="force-dynamic";
export default function SamplePass(){
  if(!stagingPreviewAllowed(process.env))notFound();
  redirect("/pass-preview/"+"03".repeat(32));
}
