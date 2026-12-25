import {notFound} from "next/navigation";
import {cookies,headers} from "next/headers";
import {access,cookieName,signedIn,type Role} from "../simulation/access";
import {simulation} from "../simulation/config";

export async function requirePilot(role:Role){
  const g=access((await headers()).get("host")??"");
  if(typeof g==="string"||process.env.HD_PILOT!=="1"||!["loopback","pilot"].includes(simulation(process.env)??""))notFound();
  const session=(await cookies()).get(cookieName(g,role))?.value;
  if(!session||!signedIn(g,role,session))notFound();
  return session;
}
