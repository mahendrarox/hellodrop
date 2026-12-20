"use client";
import { useEffect, useState } from "react";
import { available, receiptKey, referral, testNow, timerText } from "../../lib/rehearsal/offers";
import { FIXTURE_NOW } from "../../lib/feed/fixtures";
import { wholeDollars, type FaceSettings } from "../../lib/feed/face";
import { dropPath } from "../../lib/feed/navigation";
import { runState, type RestaurantSlide, type SlideDrop } from "../../lib/feed/model";

type Props = { entry: SlideDrop; slide: RestaurantSlide; settings: FaceSettings; sheet?: boolean };
export function TestAction({ entry, settings, sheet }: Props) {
  const { run, drop } = entry;
  const [now, setNow] = useState<number>();
  const [saved, setSaved] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    function tick() {
      try {
        setNow(testNow());
        setSaved((localStorage.getItem(receiptKey(drop.id)) ?? "").split("|")[0]);
      } catch {
        setFailed(true);
      }
    }
    tick();
    const timer = setInterval(tick, 1000);
    window.addEventListener("pageshow", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      window.removeEventListener("pageshow", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [drop.id]);
  const state = runState(run, now ?? FIXTURE_NOW);
  const left = Date.parse(run.closes_at) - (now ?? FIXTURE_NOW);
  const resume =
    saved === "held"
      ? "Resume checkout"
      : saved === "paid"
        ? "Show pickup pass"
        : saved === "used" || saved === "refunded"
          ? "View test order"
          : "";
  const active =
    !failed &&
    !settings.claimsPaused &&
    settings.trial === "marco" &&
    now !== undefined &&
    available(run, FIXTURE_NOW) &&
    (available(run, now) || !!resume);
  const label = failed
    ? "Storage unavailable"
    : resume ||
      (state === "closed"
        ? "Closed"
        : state === "sold_out"
          ? "Sold out"
          : state === "scheduled"
            ? "Coming soon"
            : active
              ? "Reserve for " + wholeDollars(run.price_cents)
              : "Back soon");
  return (
    <>
      {!sheet && (
        <div className="trial-strip">
          <span>Test · @marco</span>
          {state === "live" && !resume && (
            <span role="timer">
              Closes in <b>{timerText(left)}</b>
            </span>
          )}
        </div>
      )}
      <button
        type="button"
        className={(sheet ? "p1b-action" : "p1a-button") + " trial-cta"}
        data-testid={sheet ? "p1b-action" : "p1a-action"}
        disabled={!active}
        onClick={() => {
          try {
            const at = testNow();
            if (!resume && !available(run, at)) {
              setNow(at);
              return;
            }
            window.location.assign("/rehearsal/@marco?offer=" + encodeURIComponent(drop.id));
          } catch {
            setFailed(true);
          }
        }}
      >
        {label}
      </button>
    </>
  );
}
export function TestInvite({ entry, slide }: Props) {
  return (
    <button
      className="trial-invite"
      type="button"
      onClick={() => location.assign(dropPath(slide, entry) + referral)}
    >
      Try test checkout
    </button>
  );
}

// Mirror the committed remaining quantity on return from the cashier.
// A missing/corrupt hint cannot expand the original batch or authorize a sale.
export function TestStock({ entry, fact }: { entry: SlideDrop; fact: string }) {
  const [label, setLabel] = useState(fact);
  useEffect(() => {
    const sync = () => {
      try {
        const at = testNow();
        const run = entry.run;
        if (runState(run, at) === "closed") return setLabel("Closed");
        const [state, raw, eligibility, duration] = (localStorage.getItem(receiptKey(entry.drop.id)) ?? "").split("|");
        const n = Number(raw);
        setLabel(
          available(run, at) &&
            raw &&
            Number.isInteger(n) &&
            n >= 0 &&
            n <= run.quantity - run.paid_units - run.held_units
            ? n === 0
              ? state === "held"
                ? "All being claimed"
                : eligibility === "full" && /^(?:under 1 min|[1-9]\d* min|[1-9]\d* hr(?: [1-9]\d* min)?)$/.test(duration ?? "")
                  ? "Sold out in " + duration
                  : "Closed"
              : n + " left"
            : fact,
        );
      } catch {
        setLabel(fact);
      }
    };
    sync();
    window.addEventListener("storage", sync);
    window.addEventListener("pageshow", sync);
    const t = setInterval(sync, 1000);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener("pageshow", sync);
      clearInterval(t);
    };
  }, [entry, fact]);
  return <>{label}</>;
}
