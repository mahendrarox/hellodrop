"use client";
import {brandRed} from "../../lib/brand";
import { useEffect, useState } from "react";
import type { Drop } from "../../lib/drops/drop";
import { offerVersion, openConfirmLink } from "../../lib/drops/gates";
import { loadDrops } from "../studio/drops/store";
import { Hero, Pricing, Timing } from "../studio/drops/drop-views";

/**
 * VIEW-ONLY (Issue #155). This page reads the Drop from this browser's storage, so the restaurant cannot open it on
 * their own device; the only person who could press a button here is the operator. It therefore shows the exact offer
 * and records nothing: no Accept, no Decline. Restaurant confirmation happens only by the operator's phone log with
 * the caller's name, until Drops live on a server.
 */
export function ConfirmPage() {
  const [drop, setDrop] = useState<Drop | null | undefined>(undefined);
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const v = q.get("v");
    setVersion(v);
    setDrop(openConfirmLink(loadDrops().find((d) => d.id === q.get("drop")), v).drop ?? null);
  }, []);
  if (drop === undefined) return null;
  if (drop === null || !version) return <main data-testid="confirm-invalid" style={{ padding: 16 }}>This confirm link is not valid.</main>;
  const stale = version !== offerVersion(drop);
  return (
    <main data-testid="confirm-page" style={{ maxWidth: 480, margin: "0 auto", padding: 16 }}>
      {stale && <p data-testid="confirm-stale" role="alert" style={{ color: brandRed }}>This preview link is out of date: the offer has changed since the link was made. The offer shown is the latest saved one, not the version in the link.</p>}
      <h1 style={{ fontSize: 22 }}>{drop.dishName}</h1>
      <p>{drop.restaurant} — {drop.portion}</p>
      <section data-testid="offer-terms" aria-label="The offer">
        <Hero drop={drop} />
        <Pricing drop={drop} />
        <Timing drop={drop} />
        {drop.description ? <p data-testid="offer-description">{drop.description}</p> : null}
        {drop.offerCopy ? <p data-testid="offer-copy">{drop.offerCopy}</p> : null}
      </section>
      <p data-testid="confirm-view-only">This page is view-only. Nothing is recorded here.</p>
    </main>
  );
}
