import { ACCENT } from "./site-shell";
import { CLAIM_LIVE_LABEL, CLAIM_SOON_LABEL, type ClaimState } from "../lib/home/featured-drop";

const base = {
  display: "inline-flex", alignItems: "center", justifyContent: "center", minHeight: 48, minWidth: 44,
  padding: "0 20px", borderRadius: 8, fontFamily: "inherit", fontSize: 18, fontWeight: 700, textDecoration: "none",
} as const;

/** The single claim control: a disabled button while opening soon, an external link when live, nothing when ended. */
export function ClaimControl({ state, testId }: { state: ClaimState; testId: string }) {
  if (state.kind === "live") {
    return (
      <a data-testid={testId} href={state.url} target="_blank" rel="noopener noreferrer" style={{ ...base, background: ACCENT, color: "#000", border: `2px solid ${ACCENT}` }}>
        {CLAIM_LIVE_LABEL}
      </a>
    );
  }
  if (state.kind === "soon") {
    return (
      <button data-testid={testId} type="button" disabled style={{ ...base, background: "#000", color: "#b3b3b3", border: "2px solid #666", cursor: "not-allowed" }}>
        {CLAIM_SOON_LABEL}
      </button>
    );
  }
  return null;
}
