"use client";
import { useEffect, useRef, useState } from "react";
import type { DiscoverEntry, Fact } from "../../lib/discover/shortlist-file";
import {
  applyFilters, areaLabel, sameFilters, DEFAULT_FILTERS, STATES, METROS, SUB_CITIES, SEGMENTS,
  CUISINE_OPTIONS, MERCHANT_TYPES, RATING_CHIPS, type Filters,
} from "../../lib/discover/filters";

const SAVED_KEY = "dealspro.discover.savedFinds";
const SCOUTED_KEY = "dealspro.discover.scoutedNames";
const SCAN_MS = 600;
interface SavedFind { name: string; filters: Filters }
interface Job { id: number; status: "running" | "done" | "needs review" }

const ctl = { minHeight: 44, minWidth: 44, fontSize: 15, padding: "0 12px", fontFamily: "inherit" } as const;
const field = { display: "grid", gap: 4, fontSize: 14 } as const;

function Chip({ on, onClick, children, testId, disabled }: {
  on: boolean; onClick: () => void; children: React.ReactNode; testId: string; disabled?: boolean;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
      style={{ ...ctl, border: "1px solid #888", borderRadius: 22, background: on ? "#000" : "#fff", color: on ? "#fff" : "#222", fontFamily: "inherit" }}
    >
      {children}
    </button>
  );
}

const linkStyle = {
  display: "inline-flex",
  alignItems: "center",
  minHeight: 44,
  minWidth: 44,
  padding: "0 8px",
  fontSize: 14,
} as const;

function Source({ url }: { url: string | null }) {
  if (!url) return <span data-testid="no-source"> (no source)</span>;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" style={linkStyle}>
      source
    </a>
  );
}

function FactLine({ fact, testId }: { fact: Fact; testId?: string }) {
  return (
    <div data-testid={testId} style={{ overflowWrap: "anywhere", fontSize: 14 }}>
      {fact.text} <Source url={fact.url} />
    </div>
  );
}

export function DiscoverList({ entries: allEntries }: { entries: DiscoverEntry[] }) {
  const [picked, setPicked] = useState<number | null>(null);
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  // What the last run used; null until "Find merchants" is first tapped.
  const [ranWith, setRanWith] = useState<Filters | null>(null);
  // True once any filter is touched after a run, even if it is toggled back.
  const [touched, setTouched] = useState(false);
  const [job, setJob] = useState<Job | null>(null);
  const [saved, setSaved] = useState<SavedFind[]>([]);
  const [saveName, setSaveName] = useState("");
  // Names Picked for a Hunter run, remembered across runs ("scouted").
  const scoutedNames = useRef<string[]>([]);
  // The scouted names as of the last run, so a fresh Pick does not vanish mid-run.
  const [ranScouted, setRanScouted] = useState<string[]>([]);
  const runId = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(SAVED_KEY);
      if (raw) setSaved(JSON.parse(raw) as SavedFind[]);
    } catch { /* saved finds are a convenience; ignore bad storage */ }
    try {
      const raw = localStorage.getItem(SCOUTED_KEY);
      if (raw) scoutedNames.current = JSON.parse(raw) as string[];
    } catch { /* ignore bad storage */ }
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, []);

  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => {
    setTouched(true);
    setFilters((f) => ({ ...f, [k]: v }));
  };
  const scanning = job?.status === "running";
  const stale = ranWith !== null && !scanning && (touched || !sameFilters(ranWith, filters));
  // Before any run the shortlist is the file as-is (unfiltered).
  const entries = ranWith ? applyFilters(allEntries, ranWith, ranScouted) : allEntries;
  const pickedEntry = entries.find((e) => e.rank === picked);

  function run(f: Filters) {
    if (timer.current) clearTimeout(timer.current);
    const scoutedAtRun = [...scoutedNames.current];
    const id = ++runId.current; // a newer run supersedes an older one
    setPicked(null); // a new run starts back at "waiting on your pick"
    setTouched(false);
    setJob({ id, status: "running" });
    timer.current = setTimeout(() => {
      if (runId.current !== id) return;
      setRanWith(f);
      setRanScouted(scoutedAtRun);
      setJob({ id, status: "needs review" });
    }, SCAN_MS);
  }

  function pick(e: DiscoverEntry) {
    setPicked(e.rank);
    if (!scoutedNames.current.includes(e.name)) {
      scoutedNames.current = [...scoutedNames.current, e.name];
      try { localStorage.setItem(SCOUTED_KEY, JSON.stringify(scoutedNames.current)); } catch { /* ignore */ }
    }
  }

  function saveFind() {
    const name = saveName.trim() || `Find ${saved.length + 1}`;
    const next = [...saved.filter((s) => s.name !== name), { name, filters }];
    setSaved(next);
    setSaveName("");
    try { localStorage.setItem(SAVED_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  }

  function rerun(s: SavedFind) {
    setFilters(s.filters);
    run(s.filters);
  }

  return (
    <>
      <section aria-label="Saved finds" data-testid="saved-finds" style={{ display: "flex", flexWrap: "wrap", gap: 8, margin: "0 0 16px" }}>
        <strong style={{ fontSize: 14, alignSelf: "center" }}>Saved finds:</strong>
        {saved.length === 0 && <span data-testid="no-saved-finds" style={{ fontSize: 14, alignSelf: "center" }}>none yet</span>}
        {saved.map((s) => (
          <button key={s.name} type="button" data-testid="saved-find" onClick={() => rerun(s)}
            style={{ ...ctl, border: "1px solid #888", borderRadius: 22, background: "#fff" }}>
            {s.name}
          </button>
        ))}
      </section>
      <section aria-label="Filters" data-testid="filters" style={{ display: "grid", gap: 12, margin: "0 0 16px" }}>
        <label style={field}>State
          <select data-testid="filter-state" value={filters.state} onChange={(e) => set("state", e.target.value)} style={ctl}>
            {STATES.map((x) => <option key={x}>{x}</option>)}
          </select>
        </label>
        <label style={field}>Metro
          <select data-testid="filter-metro" value={filters.metro} onChange={(e) => set("metro", e.target.value)} style={ctl}>
            {METROS.map((x) => <option key={x}>{x}</option>)}
          </select>
        </label>
        <label style={field}>Sub-city
          <select data-testid="filter-subcity" value={filters.subCity} onChange={(e) => set("subCity", e.target.value)} style={ctl}>
            {SUB_CITIES.map((x) => <option key={x}>{x}</option>)}
          </select>
        </label>
        <label style={field}>Segment
          <select data-testid="filter-segment" value={filters.segment} onChange={(e) => set("segment", e.target.value)} style={ctl}>
            {SEGMENTS.map((x) => <option key={x.value} value={x.value} disabled={!x.enabled}>{x.label}{x.enabled ? "" : " (later)"}</option>)}
          </select>
        </label>
        <label style={field}>Cuisine
          <select data-testid="filter-cuisine" value={filters.cuisine} onChange={(e) => set("cuisine", e.target.value)} style={ctl}>
            <option value="">Any cuisine</option>
            {CUISINE_OPTIONS.map((x) => <option key={x}>{x}</option>)}
          </select>
        </label>
        <label style={field}>Merchant type
          <select data-testid="filter-merchant-type" value={filters.merchantType} onChange={(e) => set("merchantType", e.target.value)} style={ctl}>
            {MERCHANT_TYPES.map((x) => <option key={x.value} disabled={!x.enabled}>{x.value}{x.enabled ? "" : " (later)"}</option>)}
          </select>
        </label>
        <div role="group" aria-label="Minimum rating" style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          <span style={{ fontSize: 14 }}>Minimum rating</span>
          {RATING_CHIPS.map((r) => (
            <Chip key={r} testId="filter-rating" on={filters.minRating === r}
              onClick={() => set("minRating", filters.minRating === r ? null : r)}>{r.toFixed(1)}+</Chip>
          ))}
        </div>
        <Chip testId="filter-reviews" on={filters.reviews100} onClick={() => set("reviews100", !filters.reviews100)}>100+ reviews</Chip>
        <Chip testId="filter-takeout" on={filters.takeoutOnly} onClick={() => set("takeoutOnly", !filters.takeoutOnly)}>Takeout-ready only</Chip>
        <Chip testId="filter-exclude-scouted" on={filters.excludeScouted} onClick={() => set("excludeScouted", !filters.excludeScouted)}>Exclude already scouted</Chip>
        <button type="button" data-testid="find-merchants" onClick={() => run(filters)} disabled={scanning}
          style={{ ...ctl, fontSize: 16, fontWeight: 700, background: "#F93A25", color: "#fff", border: 0, borderRadius: 8, fontFamily: "inherit" }}>
          Find merchants
        </button>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input data-testid="save-name" aria-label="Name for this find" placeholder="Name this find" value={saveName}
            onChange={(e) => setSaveName(e.target.value)} style={{ ...ctl, flex: 1, minWidth: 120 }} />
          <button type="button" data-testid="save-find" onClick={saveFind} style={ctl}>Save this find</button>
        </div>
      </section>
      {job && (
        <p data-testid="run-status" style={{ margin: "0 0 8px", fontSize: 14 }}>
          {scanning ? "Scanning…" : "Shortlist ready"}
          {` · Run ${job.id}: ${job.status}`}
        </p>
      )}
      {ranWith && !scanning && (
        <p data-testid="shortlist-ready" style={{ margin: "0 0 8px", fontWeight: 600, overflowWrap: "anywhere" }}>
          {`Shortlist ready: ${entries.length} matching ${entries.length === 1 ? "merchant" : "merchants"} in ${areaLabel(ranWith)}.`}
        </p>
      )}
      {stale && (
        <p data-testid="stale-notice" role="status" style={{ margin: "0 0 8px", fontSize: 14, color: "#8a4b00" }}>
          Stale: the filters changed since this shortlist was found. Tap Find merchants to refresh it.
        </p>
      )}
      <p
        data-testid="shortlist-status"
        style={{ fontWeight: 600, margin: "0 0 16px", overflowWrap: "anywhere" }}
      >
        {pickedEntry
          ? `Picked for a Hunter run: ${pickedEntry.name}. Nothing has been contacted or published.`
          : "Needs review: waiting on your pick."}
      </p>
      <ol style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 16 }}>
        {entries.map((e) => (
          <li
            key={e.rank}
            data-testid="entry"
            style={{ background: "#fff", border: "1px solid #ddd", borderRadius: 12, padding: 16, minWidth: 0 }}
          >
            <h2 data-testid="entry-name" style={{ fontSize: 18, color: "#000", margin: "0 0 4px", overflowWrap: "anywhere" }}>
              {e.rank}. {e.name}
            </h2>
            <div style={{ fontSize: 14 }}>
              <span data-testid="entry-cuisine">{e.cuisine}</span>
              {" · "}
              <span data-testid="entry-rating" style={{ fontWeight: 600 }}>
                {e.rating.text}
                <Source url={e.rating.url} />
              </span>
              {" · "}
              <span data-testid="entry-reviews">
                {e.reviews.text} reviews
                <Source url={e.reviews.url} />
              </span>
            </div>
            <div data-testid="entry-takeout-fit" style={{ fontWeight: 600, margin: "4px 0" }}>
              Takeout fit: {e.takeoutFit}
            </div>
            {pickedEntry?.rank === e.rank ? (
              <div data-testid="picked-badge" style={{ minHeight: 44, display: "flex", alignItems: "center", justifyContent: "center", borderRadius: 8, background: "#000", color: "#fff", fontWeight: 700 }}>
                Picked for a Hunter run
              </div>
            ) : (
              <button
                type="button"
                data-testid="pick"
                disabled={scanning}
                onClick={() => pick(e)}
                style={{ minHeight: 44, minWidth: 44, padding: "0 16px", fontSize: 16, fontWeight: 700, width: "100%", background: "#F93A25", color: "#fff", border: 0, borderRadius: 8, fontFamily: "inherit", cursor: "pointer" }}
              >
                Pick {e.name}
              </button>
            )}
            <div style={{ marginTop: 8 }}>
              <h3 style={{ fontSize: 14, margin: "8px 0 2px" }}>Takeout evidence</h3>
              {e.takeoutEvidence.map((f, i) => (
                <FactLine key={i} fact={f} testId="evidence" />
              ))}
              <h3 style={{ fontSize: 14, margin: "8px 0 2px" }}>Red flags</h3>
              {e.redFlags.length === 0 ? (
                <div data-testid="no-red-flags" style={{ fontSize: 14 }}>No red flags</div>
              ) : (
                e.redFlags.map((f, i) => <FactLine key={i} fact={f} testId="evidence" />)
              )}
              <h3 style={{ fontSize: 14, margin: "8px 0 2px" }}>Reason to talk to them</h3>
              {e.reasons.map((f, i) => (
                <FactLine key={i} fact={f} testId="reason" />
              ))}
            </div>
          </li>
        ))}
      </ol>
    </>
  );
}
