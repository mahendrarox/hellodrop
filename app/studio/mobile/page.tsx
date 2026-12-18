import {headers} from "next/headers";
import {notFound} from "next/navigation";
import {mobileHost} from "../../../lib/studio/preview-guard";
import {RunPlanner} from "../drops/run-planner";

export const dynamic="force-dynamic";
export const metadata={title:"Studio · Mobile rehearsal",robots:{index:false,follow:false}};
export default async function MobileStudio(){
  if(!mobileHost((await headers()).get("host"),process.env))notFound();
  return <RunPlanner mobile/>;
}
