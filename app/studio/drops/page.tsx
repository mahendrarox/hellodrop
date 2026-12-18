import { StudioShell } from "../studio-shell";
import { RunPlanner } from "./run-planner";
import { DropsView } from "./drops-view";

export default function DropsPage() {
  // Only the loopback rehearsal server mounts these handlers. Existing drafts
  // are untouched and the deployed Studio continues to use its current store.
  if (process.env.NODE_ENV === "development" && process.env.HELLODROP_STUDIO_REHEARSAL === "local") {
    return <RunPlanner />;
  }
  return (
    <StudioShell>
      <DropsView />
    </StudioShell>
  );
}
