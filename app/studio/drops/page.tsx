import {brandRed} from "../../../lib/brand";
import {studioMarket} from "../../../lib/drops/market";
import {notFound} from "next/navigation";
import {LogoLockup} from "../../logo-lockup";
import { DraftList } from "./setup/use-draft";
import { setupAllowed } from "../../../lib/simulation/setup-access";
import { StudioShell } from "../studio-shell";
import { DropsView } from "./drops-view";

export default async function DropsPage() {
  if(studioMarket()){
    if(!await setupAllowed())notFound();
    return <main style={{background:"#faf8f4",minHeight:"100dvh",color:"#171716"}}>
      <header style={{background:"#111",padding:"10px 20px"}}><LogoLockup size={62}/></header>
      <div style={{maxWidth:660,padding:"18px 20px",margin:"auto"}}>
        <h1>Studio</h1>
        <a href="/studio/drops/setup" style={{display:"inline-block",padding:"15px 22px",background:brandRed,color:"white",borderRadius:32,textDecoration:"none",fontWeight:700}}>Set up a Drop</a>
        <DraftList archive/>
      </div>
    </main>;
  }
  return (
    <StudioShell>
      {await setupAllowed() && <><a href="/studio/drops/setup" style={{display:"inline-block",background:"#141414",color:"white",padding:"14px 18px",borderRadius:12,textDecoration:"none",fontWeight:700,marginBottom:16}}>Set up a Drop</a><DraftList /></>}
      <DropsView />
    </StudioShell>
  );
}
