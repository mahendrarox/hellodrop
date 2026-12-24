import {Panel} from "../../pilot-panel";
import {requirePilot} from "../../../lib/pilot/page";
export default async function StudioPilot(){
  await requirePilot("studio");
  return <Panel role="studio"/>;
}
