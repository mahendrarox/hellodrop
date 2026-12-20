"use client";
import { useEffect, useState } from "react";
import { DROP1_END, TIME_HEADER } from "./drop1";
import { paymentLink } from "./legacy-claim";

type Decision = { now: number; href: string | null };

// Static HTML carries no authority. An expired offer is terminal for this
// mount. Only elapsed time since a server observation schedules expiry.
export function useDrop1(initial: number) {
  const [decision, setDecision] = useState<Decision | null>(null);
  useEffect(() => {
    let terminal = initial >= DROP1_END;
    let stopped = false;
    let pending: AbortController | undefined;
    let expiry: number | undefined;
    let deadline = Infinity;
    function finish() {
      terminal = true;
      pending?.abort();
      clearTimeout(expiry);
      setDecision({ now: DROP1_END, href: null });
    }
    function checkDeadline() {
      if (stopped || terminal) return;
      const left = deadline - performance.now();
      if (left <= 0) finish();
      else expiry = window.setTimeout(checkDeadline, Math.min(60000, Math.ceil(left)));
    }
    async function refresh(clear = false) {
      if (terminal || stopped) return;
      if (performance.now() >= deadline) return finish();
      pending?.abort();
      if (clear) setDecision(null);
      if (document.hidden) return;
      const controller = new AbortController();
      pending = controller;
      const started = performance.now();
      const timeout = window.setTimeout(() => {
        controller.abort();
        if (!stopped && !terminal && pending === controller) setDecision(null);
      }, 5000);
      try {
        const r = await fetch("/api/legacy-claim", {cache:"no-store", signal:controller.signal});
        const stamp = r.headers.get(TIME_HEADER);
        const now = Number(stamp);
        if (!r.ok || !stamp || !/^\d+$/.test(stamp) || !Number.isSafeInteger(now))
          throw new Error("Missing server decision");
        const data = await r.json();
        if (!data || (data.href !== null && !paymentLink(data.href)))
          throw new Error("Invalid claim decision");
        if (stopped || terminal || controller.signal.aborted || pending !== controller) return;
        // Never extend authority with an older sample. Charge the full
        // round trip against the remaining lifetime, conservatively.
        deadline = Math.min(deadline, started + (DROP1_END - now));
        if (performance.now() >= deadline) return finish();
        clearTimeout(expiry);
        checkDeadline();
        if (!terminal) setDecision({now, href: data.href});
      } catch {
        if (!stopped && !terminal && pending === controller) setDecision(null);
      } finally { clearTimeout(timeout); }
    }
    const resume = () => { void refresh(true); };
    if (terminal) finish();
    else resume();
    const interval = window.setInterval(() => { void refresh(); }, 10000);
    window.addEventListener("hd:drop1-ended", finish);
    window.addEventListener("pageshow", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      stopped = true;
      pending?.abort();
      clearTimeout(expiry);
      clearInterval(interval);
      window.removeEventListener("hd:drop1-ended", finish);
      window.removeEventListener("pageshow", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [initial]);
  return decision;
}
