import {notFound} from "next/navigation";
import {Panel} from "../../pilot-panel";
import {requirePilot} from "../../../lib/pilot/page";
import {ticket} from "../../../lib/pilot/ticket";
import {isCreator} from "../../../lib/pilot/run";
export default async function Referral({params}:{params:Promise<{creator:string}>}){
  const {creator}=await params;
  if(!isCreator(creator))notFound();
  const session=await requirePilot("customer");
  return <Panel role="customer" creator={creator} ticket={ticket(creator,session)}/>;
}
