import { loadShortlist, SHORTLIST_PATH } from "../../../lib/discover/shortlist-file";
import { DiscoverList } from "./discover-list";

// Read from the shortlist file on every build; no copy of the data lives here.
export function DiscoverView() {
  const data = loadShortlist();
  return (
    <>
      <h1 style={{ fontSize: 24, margin: "0 0 8px" }}>Discover</h1>
      <p style={{ margin: "0 0 8px", fontSize: 15 }}>{data.area}</p>
      <p data-testid="ranking-rule" style={{ margin: "0 0 8px", fontSize: 14, color: "#333" }}>
        {data.rankingRule}
      </p>
      <p data-testid="data-source" style={{ margin: "0 0 16px", fontSize: 13, color: "#555" }}>
        Data source: <code>{SHORTLIST_PATH}</code>
      </p>
      <DiscoverList entries={data.entries} />
    </>
  );
}
