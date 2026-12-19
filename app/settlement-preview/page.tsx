import {notFound} from "next/navigation";
import {stagingPreviewAllowed} from "../../lib/feed/preview";
import {SettlementPreview} from "./settlement-preview";
export const dynamic="force-dynamic";
export const metadata={title:"HelloDrop · Sample settlement",robots:{index:false,follow:false}};
export default function Page(){
  if(!stagingPreviewAllowed(process.env))notFound();
  return <SettlementPreview/>;
}
