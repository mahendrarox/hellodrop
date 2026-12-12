"use client";
import { useEffect, useState } from "react";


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

export function Release({ offer = first, url, now, mobile }: {
  offer?: typeof first | null; url?: string; now: number; mobile: boolean;
}) {
  if (!offer) return <div className="hd-empty">
    <h3>Next Drop coming soon</h3>
    <p data-testid="calendar-placeholder">Drops will appear here when a restaurant release is live. Nothing is listed until it's real.</p>
  </div>;
  const ended = now >= offer.end;
  const href = paymentLink(url);
  const action = href
    ? <a className="hd-action" target="_blank" rel="noopener noreferrer" href={href}>Claim this Drop — {offer.price}</a>
    : <button className="hd-action" disabled>Opening soon</button>;
  return <>
    <article className="hd-ticket" data-testid="featured">
      <div className="hd-art" aria-hidden="true" data-testid="brand-slot"><svg viewBox="0 0 64 64" width="92"><path fill="#F93A25" d="M4 19Q4 10 14 8L48 2Q60 0 60 14V39Q60 49 52 51V63L38 53L16 57Q4 59 4 46Z"/><path fill="white" d="M32 12C28 18 19 27 19 34a13 13 0 0 0 26 0C45 27 36 18 32 12Z"/></svg></div>
      <div className="hd-details">
        <div className="hd-row"><strong>Drop #1</strong><span>{offer.cap}</span></div>
        <h3>{offer.name}</h3>
        <b>{offer.restaurant}</b>
        <p>{offer.address}</p>
        <div className="hd-time"><b>{offer.date}</b><span>{offer.serves}</span></div>
        <div className="hd-row"><strong data-testid="meal-price">{offer.price}</strong>
          {ended ? <b>This Drop has ended</b> : action}
        </div>
        <p>Prepaid — give your name and phone number at the counter.</p>
        <p>No-shows are not refunded — your meal is made for you.</p>
      </div>
    </article>
    {mobile && !ended && <div className="hd-bar" data-testid="mobile-claim"><strong>{offer.price}</strong>{action}</div>}
  </>;
}

// Start with a non-purchasable server render. Recheck on resume and at the exact pickup cutoff.
export function Calendar() {
  const [clock, setClock] = useState<{now:number; mobile:boolean} | null>(null);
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
  return <Release now={clock?.now ?? 0} mobile={clock?.mobile ?? false}
    url={clock ? process.env.NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL : undefined} />;
}
