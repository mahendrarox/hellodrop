import { notFound,redirect } from "next/navigation";
import { stagingPreviewAllowed } from "../../lib/feed/preview";
import { SAMPLE_PASS_TOKEN } from "../../lib/commerce/sample-pass";
export const dynamic="force-dynamic";
export default function SamplePass(){
  if(!stagingPreviewAllowed(process.env))notFound();
  redirect("/pass-preview/"+SAMPLE_PASS_TOKEN);
}
