import {Panel} from "../../pilot-panel";
import {requirePilot} from "../../../lib/pilot/page";
export default async function Offer(){
  await requirePilot("restaurant");
  return <Panel role="restaurant"/>;
}
