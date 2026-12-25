import {notFound} from "next/navigation";
import {Panel} from "../../pilot-panel";
import {requirePilot} from "../../../lib/pilot/page";
import {isCreator} from "../../../lib/pilot/run";
export default async function Creator({params}:{params:Promise<{creator:string}>}){
  const {creator}=await params;
  if(!isCreator(creator))notFound();
  await requirePilot(creator);
  return <Panel role={creator}/>;
}
