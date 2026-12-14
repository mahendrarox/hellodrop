"use client";
import { useEffect, useRef, useState } from "react";
import { DropListJoin } from "./droplist-join";
import { RemindMe } from "./remind-me";


// LAUNCH SCAFFOLDING (Drop #1 only): the restaurant, price, cap and end time below are
// hardcoded, not the shared Drop record. Remove this constant when the authoritative
// server Drop record lands (six secrets), and in any case after Drop #1 ends
// Thu Dec 17, 2026 8:00 PM America/Chicago.
const first = {
  restaurant: "Fuzzy's Taco Shop", name: "Regular Taco Family Meal",
  date: "Thu Dec 17 · 5–8 PM pickup", address: "13881 Midway Rd Ste 105, Farmers Branch",
  serves: "Serves 4–6", cap: "Only 25 available", price: "$25",
  end: Date.parse("2026-12-17T20:00:00-06:00"),
};

function paymentLink(input?: string) {
  if (!input || !/^https:\/\/[^/\\\s?#]/i.test(input) || /[\s\\]/.test(input)) return null;
  try {
    const url = new URL(input);
    return url.protocol === "https:" && !url.username && !url.password ? input : null;
  } catch { return null; }
}

const ATTRIBUTION = "client_reference_id=hellodrop-site";

/** Append site attribution (§70) to a validated payment URL, keeping origin, path and existing parameters exactly. */
export function attributedLink(href: string) {
  const hash = href.indexOf("#");
  let base = hash < 0 ? href : href.slice(0, hash);
  const tail = hash < 0 ? "" : href.slice(hash);
  // Attribution must appear exactly once: drop any client_reference_id already in the configured URL, keep every other parameter as written.
  const q = base.indexOf("?");
  if (q >= 0) {
    const kept = base.slice(q + 1).split("&").filter((p) => p !== "" && p.split("=")[0] !== "client_reference_id");
    base = base.slice(0, q) + (kept.length ? "?" + kept.join("&") : "");
  }
  const sep = !base.includes("?") ? "?" : /[?&]$/.test(base) ? "" : "&";
  return `${base}${sep}${ATTRIBUTION}${tail}`;
}

export function Release({ offer = first, url, now, mobile, barShown = true, droplist = false, remind = false }: {
  droplist?: boolean;
  /** Issue #266: show Remind me on the card while there is no payment link (homepage only). */
  remind?: boolean;
  offer?: typeof first | null; url?: string; now: number; mobile: boolean;
  /** The sticky bar appears only once the card's own claim row has scrolled past (never duplicates it at rest). */
  barShown?: boolean;
}) {
  if (!offer) return <div className="hd-empty">
    <h3>Next Drop coming soon</h3>
    <p data-testid="calendar-placeholder">Drops will appear here when a restaurant release is live. Nothing is listed until it's real.</p>
  </div>;
  const ended = now >= offer.end;
  const href = paymentLink(url);
  const action = href
    ? <a className="hd-action" target="_blank" rel="noopener noreferrer" href={attributedLink(href)}>Claim this Drop — {offer.price}</a>
    : <button className="hd-action hd-soon" disabled>Opening soon</button>;
  return <>
    <article className="hd-ticket" data-testid="featured">
      <div className="hd-art" data-testid="brand-slot">
        <span className="hd-pill">DROP #01 · {ended ? "ENDED" : "UPCOMING"}</span>
        <svg aria-hidden="true" viewBox="0 0 64 64" width="92"><path fill="#F93A25" d="M4 19Q4 10 14 8L48 2Q60 0 60 14V39Q60 49 52 51V63L38 53L16 57Q4 59 4 46Z"/><path fill="white" d="M32 12C28 18 19 27 19 34a13 13 0 0 0 26 0C45 27 36 18 32 12Z"/></svg>
      </div>
      <div className="hd-details">
        <b className="hd-rest"><a className="hd-restaurant-link" href="/r/fuzzys-taco-shop">{offer.restaurant}</a></b>
        <span className="hd-city">Farmers Branch, TX</span>
        {droplist && <DropListJoin />}
        <h3><a className="hd-restaurant-link" href="/d/fuzzys-taco-shop-drop-1">{offer.name}</a></h3>
        <p className="hd-meta">{offer.serves} · 25 meals total</p>
        <p className="hd-meta hd-when"><svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>{offer.date.replace("Thu Dec", "Thu, Dec")}</p>
        {remind && !ended && !href ? <>
          <div className="hd-row hd-row-cta hd-row-remind"><strong data-testid="meal-price">{offer.price}</strong>
            <RemindMe />
          </div>
          <div className="hd-row hd-row-soon">{action}</div>
        </> : <>
          <div className="hd-row hd-row-cta"><strong data-testid="meal-price">{offer.price}</strong>
            {ended ? <b>This Drop has ended</b> : action}
          </div>
        </>}
        <p className="hd-fine">{offer.address}</p>
        <p className="hd-fine">Prepaid — give your name and phone number at the counter.</p>
        <p className="hd-fine">No-shows are not refunded — your meal is made for you.</p>
      </div>
    </article>
    {mobile && !ended && barShown && <div className="hd-bar" data-testid="mobile-claim"><strong>{offer.price}</strong>{action}</div>}
  </>;
}

// Start with a non-purchasable server render; after the cutoff the server render is already the ended state. Recheck on resume and at the exact pickup cutoff.
export function Calendar({ serverNow = 0, droplist = false, remind = false }: { serverNow?: number; droplist?: boolean; remind?: boolean }) {
  const [clock, setClock] = useState<{now:number; mobile:boolean} | null>(null);
  const [past, setPast] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const cta = box.current?.querySelector(".hd-row-cta");
    if (!cta || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => { const e = entries[entries.length - 1]; setPast(!e.isIntersecting && e.boundingClientRect.bottom < 0); });
    io.observe(cta);
    return () => io.disconnect();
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
  return <div ref={box}><Release now={clock?.now ?? (serverNow >= first.end ? serverNow : 0)} mobile={clock?.mobile ?? false} barShown={past} droplist={droplist} remind={remind}
    url={clock ? process.env.NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL : undefined} /></div>;
}
