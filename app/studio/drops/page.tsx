import { DraftList } from "./setup/use-draft";
import { setupAllowed } from "../../../lib/simulation/setup-access";
import { StudioShell } from "../studio-shell";
import { DropsView } from "./drops-view";

export default async function DropsPage() {
  return (
    <StudioShell>
      {await setupAllowed() && <><a href="/studio/drops/setup" style={{display:"inline-block",background:"#141414",color:"white",padding:"14px 18px",borderRadius:12,textDecoration:"none",fontWeight:700,marginBottom:16}}>Set up a Drop</a><DraftList /></>}
      <DropsView />
    </StudioShell>
  );
}
