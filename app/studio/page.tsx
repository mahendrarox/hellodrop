import { StudioShell } from "./studio-shell";
import { DiscoverView } from "./discover/discover-view";

/** Studio home: the shell with Discover as the landing tab. */
export default function Home() {
  return (
    <StudioShell>
      <DiscoverView />
    </StudioShell>
  );
}
