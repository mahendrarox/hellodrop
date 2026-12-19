"use client";
import { useEffect, useRef, useState } from "react";
import { DropListJoin } from "./droplist-join";
import { RemindMe } from "./remind-me";
import { DropMedia } from "./drop-media";
import { DropShare } from "./drop-share";
import type { DropMediaSource } from "../lib/drops/drop-media";
import { paymentLink } from "../lib/release/legacy-claim";
import { ClaimAction } from "./claim-action";


// LAUNCH SCAFFOLDING (Drop #1 only): the restaurant, price, cap and end time below are
// hardcoded, not the shared Drop record. Remove this constant when the authoritative
// server Drop record lands (six secrets), and in any case after Drop #1 ends
// Thu Dec 17, 2026 8:00 PM America/Chicago.
const first = {
  restaurant: "Fuzzy's Taco Shop", name: "Regular Taco Family Meal",
  date: "Thu Dec 17 · 5–8 PM pickup", address: "13881 Midway Rd Ste 105, Farmers Branch",
  description: "A taco night for the whole family, without the cooking.",
  serves: "Serves 4–6", cap: "Only 25 available", price: "$25",
  priceCents: 2500, maxServings: 6, pickupMonth: "DEC", pickupDay: "17", pickupWeekday: "THU",
  canonical: "https://www.hellodrop.ai/d/fuzzys-taco-shop-drop-1",
  end: Date.parse("2026-12-17T20:00:00-06:00"),
};

export function Release({ offer = first, claimHref, now, mobile, barShown = true, droplist = false, remind = false, media, share = false }: {
  share?: boolean;
  media?: DropMediaSource;
  droplist?: boolean;
  /** Issue #266: show Remind me on the card while there is no payment link (homepage only). */
  remind?: boolean;
  offer?: typeof first | null; claimHref?: string | null; now: number; mobile: boolean;
  /** The sticky bar appears only once the card's own claim row has scrolled past (never duplicates it at rest). */
  barShown?: boolean;
}) {
  if (!offer) return <div className="hd-empty">
    <h3>Next Drop coming soon</h3>
    <p data-testid="calendar-placeholder">Drops will appear here when a restaurant release is live. Nothing is listed until it's real.</p>
  </div>;
  const ended = now >= offer.end;
  // claimHref comes exclusively from the server gate (not a public build variable).
  const href = paymentLink(claimHref);
  const action = <ClaimAction href={href} price={offer.price} />;
  return <>
    <article className="hd-ticket" data-testid="featured">
      <div className="hd-art hd-art-portrait" data-testid="brand-slot">
        <span className="hd-pill">DROP #01 · {ended ? "ENDED" : "UPCOMING"}</span>
        <DropMedia media={media} />
      </div>
      <div className="hd-details">
        <div className="hd-restaurant-line">
          <div><b className="hd-rest"><a className="hd-restaurant-link" href="/r/fuzzys-taco-shop">{offer.restaurant}</a></b>
            <span className="hd-city">Farmers Branch, TX</span></div>
          {share && !ended && <DropShare url={offer.canonical} title={offer.name + " at " + offer.restaurant} />}
        </div>
        <h3><a className="hd-restaurant-link" href="/d/fuzzys-taco-shop-drop-1">{offer.name}</a></h3>
        <p className="hd-description" data-testid="drop-description">{offer.description}</p>
        <p className="hd-meta hd-serving">{offer.serves} · 25 meals total</p>
        <div className="hd-value" data-testid="drop-value">
          <strong data-testid="meal-price">{offer.price}</strong>
          <div><b>From {"$" + (offer.priceCents / 100 / offer.maxServings).toFixed(2)} per person</b><small>Based on {offer.maxServings} servings</small></div>
        </div>
        <div className="hd-batch" data-testid="drop-batch"><b>Limited batch</b><span>25 meals total</span></div>
        <div className="hd-pickup" data-testid="pickup-window">
          <div className="hd-date-tile" aria-hidden="true"><span>{offer.pickupMonth}</span><b>{offer.pickupDay}</b><span>{offer.pickupWeekday}</span></div>
          <div><b>Your pickup window</b><p className="hd-meta hd-when"><svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg><span>{offer.date.replace("Thu Dec", "Thu, Dec")}</span></p><small>Pick up fresh at the restaurant</small></div>
        </div>
        <div className="hd-row hd-row-cta">
          {ended ? <b>This Drop has ended</b> : <>
            {action}
            {remind && !href && <RemindMe home />}
          </>}
        </div>
        {!ended && href && <p className="hd-checkout-note">Prepaid checkout</p>}
        {droplist && <DropListJoin />}
        <p className="hd-trust-note">Local restaurant · Fresh pickup</p>
        <p className="hd-fine">{offer.address}</p>
        <p className="hd-fine">Prepaid — give your name and phone number at the counter.</p>
        <p className="hd-fine">No-shows are not refunded — your meal is made for you.</p>
      </div>
    </article>
    {mobile && !ended && barShown && <div className="hd-bar" data-testid="mobile-claim"><strong>{offer.price}</strong>{action}</div>}
  </>;
}

// Start with a non-purchasable server render; after the cutoff the server render is already the ended state. Recheck on resume and at the exact pickup cutoff.
export function Calendar({ serverNow = 0, droplist = false, remind = false, media }: { serverNow?: number; droplist?: boolean; remind?: boolean; media?: DropMediaSource }) {
  const [clock, setClock] = useState<{now:number; mobile:boolean} | null>(null);
  const [past, setPast] = useState(false);
  const [claimHref, setClaimHref] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const cta = box.current?.querySelector(".hd-row-cta");
    if (!cta) return;
    // A tall media card can jump from below to above the viewport without
    // crossing an IntersectionObserver threshold. Measure actual geometry
    // on scroll as well; never duplicate the action while it is visible.
    const measure = () => setPast(cta.getBoundingClientRect().bottom < 0);
    measure();
    const io = typeof IntersectionObserver !== "undefined" ? new IntersectionObserver(measure) : null;
    io?.observe(cta);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    if (box.current) ro?.observe(box.current);
    ro?.observe(cta);
    window.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    return () => {
      io?.disconnect();
      ro?.disconnect();
      window.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
    };
  }, []);
  useEffect(() => {
    // Static HTML is always blocked. Only the uncached server response may
    // enable the link. On resuming a page, discard the old decision first.
    let stopped = false;
    let pending: AbortController | undefined;
    async function refresh(clear = false) {
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      if (clear) setClaimHref(null);
      const timeout = window.setTimeout(() => controller.abort(), 5000);
      try {
        const response = await fetch("/api/legacy-claim", { cache: "no-store", signal: controller.signal });
        const data = response.ok ? await response.json() : null;
        if (!stopped && pending === controller) setClaimHref(paymentLink(data?.href));
      } catch {
        if (!stopped && pending === controller) setClaimHref(null);
      } finally { clearTimeout(timeout); }
    }
    const resume = () => { void refresh(true); };
    resume();
    const interval = window.setInterval(() => { void refresh(); }, 10000);
    window.addEventListener("pageshow", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      stopped = true;
      pending?.abort();
      clearInterval(interval);
      window.removeEventListener("pageshow", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, []);
  useEffect(() => {
    const screen = matchMedia("(max-width: 760px)");
    let timer: number;
    function sync() {
      clearTimeout(timer);
      const now = Date.now();
      setClock({ now, mobile: screen.matches });
      if (now < first.end) timer = window.setTimeout(sync, Math.min(first.end - now, 60000));
    }
    sync();
    screen.addEventListener("change", sync);
    window.addEventListener("pageshow", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      clearTimeout(timer);
      screen.removeEventListener("change", sync);
      window.removeEventListener("pageshow", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);
  return <div ref={box} data-clock-ready={!!clock}><Release now={clock?.now ?? (serverNow >= first.end ? serverNow : 0)} mobile={clock?.mobile ?? false} barShown={past} droplist={droplist} remind={remind} media={media} share
    claimHref={clock ? claimHref : null} /></div>;
}
