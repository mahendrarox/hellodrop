"use client";
/** Astra visual kit component (Dec 13, 2026), integrated verbatim for §80/§81.
 *  Mounted by Issue #258 via droplist-join.tsx (join/opt-out work server-side).
 *  Joined only after confirmed success; open only with server-confirmed eligibility,
 *  window and early allocation. Joining grants no access to an active release. */
import * as React from "react";
import "./drop-list-banner.css";

export type DropListProps = {
  locationName: string;
  pending?: boolean;
  title?: string; detail?: string; // optional copy override (Issue #258: no First Access promise)
  onAction: () => void; // join or manage, supplied by the existing parent
} & ({state: "invite" | "joined"} | {state: "open"; publicTime: string});

export function DropListBanner(props: DropListProps): React.ReactElement {
  const member = props.state !== "invite";
  const label = member ? "On the DropList" : "Join DropList";
  const title = props.state === "open" ? "First access is open" :
    member ? "You’re on the list" : "Get first access";
  const detail = props.state === "open" ? "Public release at " + props.publicTime + "." :
    member ? "Manage your membership anytime." : "To this restaurant’s next Drops.";
  const shownTitle = props.title ?? title, shownDetail = props.detail ?? detail;
  return <div className="hd-dl" data-state={props.state}>
    <div className="hd-dl-strip">
      <div aria-live="polite"><div className="hd-dl-title">{shownTitle}</div>
        <div className="hd-dl-detail">{shownDetail}</div></div>
      <button type="button" className="hd-dl-btn" onClick={props.onAction}
        aria-label={label + " — " + (member ? "manage membership at " : "") + props.locationName}
        disabled={props.pending} aria-busy={!!props.pending}>
        <svg aria-hidden="true" viewBox="0 0 24 24" width="23" height="23"
          fill={member ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
          <path d="M12 21 3.5 12.4C-2 6.5 5.7-1 12 6.1 18.3-1 26 6.5 20.5 12.4Z"/>
        </svg>{label}
      </button>
    </div>
  </div>;
}
