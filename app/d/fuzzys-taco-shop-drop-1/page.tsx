import { serverNow } from "../../../lib/time/server-clock";
import { SiteShell } from "../../site-shell";
import { Calendar } from "../../release";
import { getDrop1Media } from "../../../lib/drops/drop1-media.server";
import { RemindMe } from "../../remind-me";
import "../../home.css";
import "../../r/[slug]/restaurant.css";

/** Canonical public Drop page (Issue #226) for Drop #1. Static segment so it
 *  prerenders (dynamic route would 500 in production via startup guard). Any other /d/:id rewrites to the Studio preview shell.
 *  DropList heart banner mounted (Issue #258): future-Drops interest only, no First Access promise for Drop #1. */
export const metadata = {
  title: "Regular Taco Family Meal at Fuzzy's Taco Shop — HelloDrop Drop #1",
  description: "Drop #1: Regular Taco Family Meal, serves 4–6, $25 prepaid, Thu Dec 17 5–8 PM pickup at Fuzzy's Taco Shop, Farmers Branch.",
  alternates: { canonical: "https://www.hellodrop.ai/d/fuzzys-taco-shop-drop-1" },
  openGraph: {
    title: "Regular Taco Family Meal at Fuzzy's Taco Shop — HelloDrop Drop #1",
    description: "Drop #1: Regular Taco Family Meal, serves 4–6, $25 prepaid, Thu Dec 17 5–8 PM pickup at Fuzzy's Taco Shop, Farmers Branch.",
    url: "https://www.hellodrop.ai/d/fuzzys-taco-shop-drop-1",
    siteName: "HelloDrop",
    type: "website",
  },
};

export default function DropPage() {
  return (
    <SiteShell>
      <section className="hd-restaurant" data-testid="drop-page">
        <p className="hd-restaurant-kicker">Drop #1 · Farmers Branch</p>
        <h1>Regular Taco Family Meal</h1>
        <p className="hd-restaurant-address">
          <a className="hd-restaurant-link" href="/r/fuzzys-taco-shop" style={{ color: "#fff" }}>Fuzzy&apos;s Taco Shop</a>
          {" · "}13881 Midway Rd Ste 105, Farmers Branch, TX 75244
        </p>
        <p style={{ color: "#d4d4d8", lineHeight: 1.6, maxWidth: "62ch" }}>
          A limited, prepaid family meal Drop. Claim and prepay before it sells out,
          then give your name and phone number at the counter during the pickup window.
        </p>
      </section>
      <section id="release-calendar" data-testid="release-calendar" aria-labelledby="release-calendar-h" className="hd-restaurant-drop">
        <h2 id="release-calendar-h">Claim</h2>
        <RemindMe />
        <Calendar serverNow={serverNow()} droplist media={getDrop1Media()} />
      </section>
      <section className="hd-restaurant-how">
        <h2>How pickup works</h2>
        <p>Thu Dec 17, 5–8 PM pickup at the counter. Your meal is made for you — no-shows are not refunded.</p>
      </section>
    </SiteShell>
  );
}
