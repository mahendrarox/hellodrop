import { StudioShell } from "./studio-shell";
import { DiscoverView } from "./scout/discover-view";

/** Studio home: the shell with Scout as the landing tab. */
export default function Home() {
  return (
    <StudioShell>
      <DiscoverView />
    </StudioShell>
  );
}
