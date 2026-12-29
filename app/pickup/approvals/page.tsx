import {notFound} from "next/navigation";
import {headers,cookies} from "next/headers";
import {access,cookieName,signedIn} from "../../../lib/simulation/access";
import {LogoLockup} from "../../logo-lockup";
import {PublicationBoard} from "../../studio/drops/publication-board";

export default async function Approvals(){
  const gate=access((await headers()).get("host")??"");
  if(process.env.HD_CATALOG_TEST!=="1"||typeof gate!=="object"||
    !signedIn(gate,"restaurant",(await cookies()).get(cookieName(gate,"restaurant"))?.value))notFound();
  return <main style={{maxWidth:620,padding:20,margin:"auto",background:"#faf8f4",color:"#171716"}}>
    <LogoLockup size={64}/><h1>Restaurant review</h1>
    <PublicationBoard role="restaurant"/>
  </main>;
}
