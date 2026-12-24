import {cookies,headers} from "next/headers";
import {notFound} from "next/navigation";
import {access,cookieName,signedIn,type Role} from "./access";

// Recheck at the server render boundary, independently of the login screen.
export async function requireStageRole(role:Role){
  const gate=access((await headers()).get("host")??"");
  if(gate==="off")return;
  if(gate==="closed"||!signedIn(gate,role,(await cookies()).get(cookieName(gate,role))?.value))notFound();
}
