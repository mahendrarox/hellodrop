import {notFound} from "next/navigation";
import {enabled} from "../../lib/pilot/verify";
import {requirePilot} from "../../lib/pilot/page";
import {MyPasses} from "./passes";
export default async function Passes(){
  await requirePilot("customer");
  if(!enabled(process.env))notFound();
  return <MyPasses/>;
}
