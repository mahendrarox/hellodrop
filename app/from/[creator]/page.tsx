import {pilotStore} from "../../../lib/pilot/store";
import {sharing} from "../../../lib/pilot/run";
import {notFound,redirect} from "next/navigation";
import {Panel} from "../../pilot-panel";
import {requirePilot} from "../../../lib/pilot/page";
import {ticket} from "../../../lib/pilot/ticket";
import {isCreator} from "../../../lib/pilot/run";
export default async function Referral({params}:{params:Promise<{creator:string}>}){
  const {creator}=await params;
  if(!isCreator(creator))notFound();
  const session=await requirePilot("customer");
  if(!sharing((await pilotStore().load()).batch,creator,Date.now()))redirect("/prosper/saffron-table/biryani");
  return <Panel role="customer" creator={creator} ticket={ticket(creator,session)}/>;
}
