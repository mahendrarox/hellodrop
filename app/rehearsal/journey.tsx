"use client";
import { useEffect, useRef, useState } from "react";
import type { PGlite } from "@electric-sql/pglite";
import QRCode from "qrcode";
import jsQR from "jsqr";
import { testNow, receiptKey, type FoodOffer } from "../../lib/rehearsal/offers";
import { advance, type Selection, type Snapshot, type Action } from "../../lib/rehearsal/engine";
import { checkoutLabel, disclosure } from "../../lib/droplist/copy";
import { LogoLockup } from "../logo-lockup";
import { cardFacts } from "../../lib/demand/report";
import { ShareCard } from "./demand/preview";
import { connect } from "./local";
import css from "./journey.module.css";
const usd = (n: number) => "$" + (n / 100).toFixed(2);
function Countdown({ expires }: { expires: Date }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.floor((+expires - now) / 1000));
  return (
    <span>
      {s
        ? `Held for ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`
        : "Hold expired · release and try again"}
    </span>
  );
}
function decode(img: HTMLImageElement) {
  const c = document.createElement("canvas");
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const ctx = c.getContext("2d")!;
  ctx.drawImage(img, 0, 0);
  return jsQR(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height)?.data ?? "";
}
export function Journey({ schema, offer }: { schema: string; offer?: FoodOffer }) {
  const name = offer?.run.name ?? "Family Biryani";
  const seller = offer ? offer.restaurant + " · " + offer.area : "Spice Table · Prosper";
  const selection = useRef<Selection | undefined>(undefined);
  const [closed, close] = useState(false);
  const [sample, setSample] = useState<Awaited<ReturnType<typeof advance>>["demand"]>();
  function remember({ snapshot, demand }: Awaited<ReturnType<typeof advance>>) {
    // A small navigation hint only. SQL, never this cache, authorizes actions.
    const duration = demand && cardFacts(demand.report)?.duration;
    if (offer)
      localStorage.setItem(
        receiptKey(offer.id),
        [snapshot.state ?? "", snapshot.available, duration ? "full" : "", duration ?? ""].join("|"),
      );
    setSample(demand);
    set(snapshot);
  }
  const db = useRef<PGlite | null>(null),
    working = useRef(false),
    img = useRef<HTMLImageElement>(null);
  const [s, set] = useState<Snapshot>(),
    [error, warn] = useState(""),
    [units, qty] = useState(1),
    [consent, opt] = useState(false);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (s || error) return;
    const timer = window.setTimeout(() => setSlow(true), 12000);
    return () => window.clearTimeout(timer);
  }, [!!s, !!error]);
  const [busy, lock] = useState(false),
    [mode, view] = useState<"default" | "cashier" | "report">("default");
  const [code, enter] = useState(""),
    [qr, show] = useState(""),
    [loaded, ready] = useState(false),
    [result, note] = useState("");
  useEffect(() => {
    let live = true,
      done!: () => void;
    const stop = new Promise<void>((resolve) => {
      done = resolve;
    });
    const release = () => {
      live = false;
      db.current = null;
      done();
    };
    const resume = (e: PageTransitionEvent) => {
      if (e.persisted) location.reload();
    };
    window.addEventListener("pagehide", release);
    window.addEventListener("pageshow", resume);
    const fail = (e: unknown) => {
      if (live) {
        console.error("Test storage unavailable", e instanceof Error ? e.message : "");
        warn(
          e instanceof Error && e.message === "busy"
            ? "Close the other test tab and reload."
            : "This test needs local storage and a recent browser. Reload to try again.",
        );
      }
    };
    let clock: number | undefined;
    if (offer) {
      try {
        const deadline = Date.now() + Date.parse(offer.run.closes_at) - testNow();
        selection.current = { ...offer, deadline };
        const check = () => close(Date.now() >= deadline);
        check();
        clock = window.setInterval(check, 1000);
      } catch (e) {
        fail(e);
        return () => {
          release();
          window.removeEventListener("pagehide", release);
          window.removeEventListener("pageshow", resume);
        };
      }
    }
    connect(
      schema,
      (d) => {
        if (!live) return;
        db.current = d;
        advance(d, { type: "load" }, undefined, selection.current)
          .then((r) => {
            if (live) remember(r);
          })
          .catch(fail);
      },
      stop,
      selection.current,
    ).catch(fail);
    return () => {
      clearInterval(clock);
      release();
      window.removeEventListener("pagehide", release);
      window.removeEventListener("pageshow", resume);
    };
  }, [schema, offer]);
  useEffect(() => {
    let live = true;
    ready(false);
    show("");
    if (s?.token)
      QRCode.toDataURL(s.token, { width: 260, margin: 3, color: { dark: "#19191c", light: "#ffffff" } })
        .then((value) => {
          if (live) show(value);
        })
        .catch(() => {
          if (live) warn("Use the pickup code below.");
        });
    return () => {
      live = false;
    };
  }, [s?.token]);
  async function act(a: Action) {
    if (!db.current || working.current) return;
    working.current = true;
    lock(true);
    warn("");
    note("");
    try {
      const connection = db.current;
      const r = await advance(connection, a, s?.run, selection.current);
      // Flush the SQL pages into IndexedDB before showing success. A phone
      // may navigate away immediately, without waiting for pagehide cleanup.
      await connection.exec("CHECKPOINT");
      await connection.syncToFs();
      remember(r);
      if (r.status === "mismatch")
        warn("Test payments did not match. Sharing and reconciliation are paused.");
      if (a.type === "interest" || a.type === "confirmInterest" || a.type === "resell") return;
      if (a.type === "redeem") {
        const outcome: Record<string, string> = {
          used: "Pickup confirmed",
          already_used: "Already redeemed · no second pickup",
          not_found: "Code doesn’t match this order",
          refunded: "Refunded · pickup blocked",
          rate_limited: "Too many attempts. Wait a minute.",
        };
        note(outcome[r.status] ?? "Pickup unavailable");
      } else if (a.type === "refund" || a.type === "reconcile") {
        view("report");
      } else if (a.type !== "yes") {
        view("default");
        enter("");
        qty(1);
        opt(false);
      }
      if (a.type !== "yes") window.scrollTo(0, 0);
    } catch (e) {
      setSample(undefined); // Never leave an export available after an uncertain write.
      const msg = e instanceof Error ? e.message : "";
      warn(
        msg.includes("Drop closed") || msg.includes("Run not live")
          ? "This test Drop is closed. Choose another item."
          : msg.includes("Hold expired")
            ? "Release the expired hold, then reserve again."
            : msg.includes("rate limited")
              ? "Reservation limit reached. Try a fresh buyer."
              : "That step didn’t finish. Reload to check the saved order.",
      );
    } finally {
      working.current = false;
      lock(false);
    }
  }
  function switchTo(m: typeof mode) {
    view(m);
    note("");
    warn("");
    window.scrollTo(0, 0);
  }
  const state = s?.state,
    used = state === "used",
    refunded = state === "refunded",
    paid = state === "paid",
    held = state === "held";
  const d = sample?.report;
  const facts = d && cardFacts(d);
  const report = mode === "report" || refunded;
  const index = report ? 3 : mode === "cashier" || used ? 2 : paid ? 1 : 0;
  return (
    <main className={css.page}>
      <div className={css.wrap}>
        <header>
          <div style={{ width: 56 }}>
            <LogoLockup />
          </div>
          <div>
            <b>Staging · Test order</b>
            <small>No charges, texts or payouts</small>
          </div>
        </header>
        <ol>
          {["Checkout", "Pass", "Pickup", "Earnings"].map((text, i) => (
            <li key={text} aria-current={i === index ? "step" : undefined} data-done={i < index}>
              {text}
            </li>
          ))}
        </ol>
        {error && (
          <div role="alert">
            {error} <button onClick={() => location.reload()}>Reload</button>
          </div>
        )}
        {!s && !error && (
          <section className={css.body}>
            <b>{name} · Via @marco</b>
            <p role="status">
              {slow
                ? "Still loading. You can wait or retry without clearing your saved order."
                : "Opening your test order… The first visit downloads about 5 MB."}
            </p>
            {slow && <button onClick={() => location.reload()}>Retry loading</button>}
          </section>
        )}
        {s && (
          <fieldset disabled={busy}>
            {!state || held ? (
              <section>
                <div
                  className={css.hero}
                  style={
                    offer
                      ? {
                          backgroundImage:
                            "linear-gradient(#170a0010 12%,#100600f2),url(" + offer.run.poster_url + ")",
                        }
                      : undefined
                  }
                >
                  <span>
                    {held ? (
                      <Countdown expires={s.expires!} />
                    ) : offer ? (
                      s.available + " left"
                    ) : (
                      s.available + " of 25 left"
                    )}
                  </span>
                  <h1>{name}</h1>
                  <div>{seller}</div>
                </div>
                <div className={css.body}>
                  <div className={css.line}>
                    <b>Via @{s.handle}</b>
                    <small>{offer?.metro ?? "DFW"} · 24-hour referral</small>
                  </div>
                  {offer ? (
                    <>
                      <p>
                        {offer.run.description} Contains {offer.run.allergens.join(", ")}.
                      </p>
                      <b>Pickup · {offer.run.use_window_text}</b>
                    </>
                  ) : (
                    <p>One family tray with raita. Restaurant pickup. Contains milk.</p>
                  )}
                  <div className={css.line}>
                    <b>
                      {usd(s.price)} {offer ? "each" : "per tray"}
                    </b>
                    {held ? (
                      <b>Qty {s.units}</b>
                    ) : (
                      <div className={css.stepper}>
                        <button
                          aria-label={offer ? "Remove one" : "Remove tray"}
                          disabled={units <= 1}
                          onClick={() => qty(units - 1)}
                        >
                          −
                        </button>
                        <b>{units}</b>
                        <button
                          aria-label={offer ? "Add one" : "Add tray"}
                          disabled={units >= Math.min(s.available, offer?.run.max_units_per_phone ?? 4)}
                          onClick={() => qty(units + 1)}
                        >
                          +
                        </button>
                      </div>
                    )}
                  </div>
                  {held ? (
                    <>
                      <h2>Test checkout</h2>
                      <p>
                        {s.units} held · {s.available} still available
                      </p>
                      <p>Verified sample buyer. Payment is simulated. No card needed.</p>
                      <button className={css.primary} onClick={() => act({ type: "pay" })}>
                        Simulate payment · {usd(s.price * s.units)}
                      </button>
                      <button onClick={() => act({ type: "cancel" })}>Release hold</button>
                    </>
                  ) : (
                    <>
                      {s.confirmed ? (
                        <p>♥ You’re on the sample DropList</p>
                      ) : (
                        <label className={css.check}>
                          <input type="checkbox" checked={consent} onChange={(e) => opt(e.target.checked)} />
                          {checkoutLabel}
                        </label>
                      )}
                      {consent && <small>{disclosure}</small>}
                      <button
                        className={css.primary}
                        disabled={closed}
                        onClick={() => act({ type: "reserve", units, consent })}
                      >
                        {closed ? "Drop closed" : "Reserve for " + usd(s.price * units)}
                      </button>
                      <small>5-minute hold · No service fees</small>
                      {d && d.units === 0 && s.available > 1 && !closed && (
                        <div className={css.scenario}>
                          <b>Test a sell-out</b>
                          <p>Simulate other buyers, then reserve the last one yourself.</p>
                          <button onClick={() => act({ type: "prime" })}>
                            Simulate {s.available - 1} sold · leave 1
                          </button>
                        </div>
                      )}
                      {d && d.units > 0 && (
                        <p role="status">
                          {d.units} of {d.quantity} sold · Reserve the last one to test the card.
                        </p>
                      )}
                    </>
                  )}
                </div>
              </section>
            ) : (
              <section>
                <div className={css.body}>
                  <div className={css.line}>
                    <b>Order {s.claim?.slice(0, 8)}</b>
                    <small>
                      {s.units} × {name}
                    </small>
                  </div>
                  {offer && (
                    <p>
                      {seller} · Pickup {offer.run.use_window_text}
                    </p>
                  )}
                  {facts && (
                    <a className={css.sold} href="#batch">
                      Sold out in {facts.duration} · See card ↓
                    </a>
                  )}
                  {report ? (
                    <>
                      <h1>{refunded ? "Order refunded" : "Creator earnings"}</h1>
                      <p>
                        @{s.handle} · {s.first_sale ? "New" : "Returning"} customer · Run {s.seq}
                      </p>
                      <div className={css.reward}>
                        <small>
                          {refunded ? "Void" : s.earning === "payable" ? "Payable" : "Pending reconciliation"}
                        </small>
                        <strong>{usd(refunded ? 0 : s.fee)}</strong>
                      </div>
                      <dl>
                        {[
                          ["Customer paid", s.units * s.price],
                          ["Refund", refunded ? s.units * s.price : 0],
                          ["Restaurant net", s.restaurant],
                          ["HelloDrop commission", s.gross - s.restaurant],
                          ["Creator share", refunded ? 0 : s.fee],
                        ].map(([label, n]) => (
                          <div className={css.line} key={label}>
                            <dt>{label}</dt>
                            <dd>{usd(Number(n))}</dd>
                          </div>
                        ))}
                      </dl>
                      <small>
                        One reward per eligible order, paid from HelloDrop’s commission. No transfer is
                        initiated.
                      </small>
                      {used && s.earning === "pending" && (
                        <button className={css.primary} onClick={() => act({ type: "reconcile" })}>
                          Reconcile test payment
                        </button>
                      )}
                      {used && s.earning === "payable" && (
                        <p role="status">Payment matched · {s.redeemed} pickup</p>
                      )}
                      {used && <button onClick={() => switchTo("cashier")}>Check duplicate scan</button>}
                      {(refunded || s.earning === "payable") && (
                        <>
                          <button className={css.primary} onClick={() => act({ type: "repeat" })}>
                            New referral · returning buyer
                          </button>
                          <button onClick={() => act({ type: "restart" })}>Start with a new buyer</button>
                        </>
                      )}
                    </>
                  ) : (
                    <>
                      <h1>
                        {mode === "cashier"
                          ? "Restaurant pickup"
                          : used
                            ? "Pass redeemed"
                            : "Your pickup pass"}
                      </h1>
                      <p>
                        {!offer && seller + " · "}
                        {usd(s.gross)} paid
                      </p>
                      {qr && (
                        <img
                          className={css.qr}
                          ref={img}
                          src={qr}
                          alt="Test pickup QR code"
                          onLoad={() => ready(true)}
                        />
                      )}
                      <strong className={css.code}>{s.code}</strong>
                      {mode === "cashier" ? (
                        <>
                          <div role="status" className={css.result}>
                            {result ||
                              (used ? "Pickup complete" : "Verify the order before handing it over.")}
                          </div>
                          <button
                            className={css.primary}
                            disabled={!loaded}
                            onClick={() => act({ type: "redeem", code: decode(img.current!) })}
                          >
                            {used ? "Scan again" : "Scan displayed QR"}
                          </button>
                          {!used && (
                            <>
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  void act({ type: "redeem", code });
                                }}
                              >
                                <input
                                  aria-label="Pickup code"
                                  placeholder="Or enter pickup code"
                                  value={code}
                                  maxLength={12}
                                  onChange={(e) => enter(e.target.value)}
                                />
                                <button disabled={!code.trim()}>Redeem code</button>
                              </form>
                              <button onClick={() => act({ type: "refund" })}>
                                Sold out · simulate full refund
                              </button>
                            </>
                          )}
                          {used && <button onClick={() => switchTo("report")}>View creator earnings</button>}
                          {!used && <button onClick={() => switchTo("default")}>Back to pass</button>}
                        </>
                      ) : (
                        <>
                          {s.confirmed ? (
                            <p>♥ You’re on the sample DropList</p>
                          ) : (
                            s.join_list && (
                              <button onClick={() => act({ type: "yes" })}>
                                Simulate YES to join DropList
                              </button>
                            )
                          )}
                          <button className={css.primary} onClick={() => switchTo("cashier")}>
                            {used ? "Check duplicate scan" : "Switch to cashier"}
                          </button>
                          {used && <button onClick={() => switchTo("report")}>View creator earnings</button>}
                          <small>
                            Creator reward · {usd(s.fee)} {s.earning}
                          </small>
                        </>
                      )}
                    </>
                  )}
                </div>
              </section>
            )}
            {sample && d && d.seconds !== null && !error && (
              <section className={css.batch} id="batch" aria-label="Restaurant demand">
                <div className={css.body}>
                  <small>RESTAURANT · SIMULATED BATCH</small>
                  <h2>
                    {facts
                      ? "Sold out in " + facts.duration
                      : s.available > 0 && !closed
                        ? "Reopened · card paused"
                        : "Card paused"}
                  </h2>
                  <p>
                    {d.restaurant} · {d.area} · {d.dish}
                  </p>
                  <div aria-live="polite">
                    <b>
                      {d.units} of {d.quantity} sold
                    </b>{" "}
                    · {d.orders} orders · {d.buyers} buyers
                    <p>{d.first_ten} sold in the first 10 min</p>
                    <p>{d.requests} confirmed next-Drop {d.requests === 1 ? "request" : "requests"}</p>
                  </div>
                  {facts && (
                    <>
                      <small>
                        {sample.pending
                          ? "Waiting for the non-buyer’s reply."
                          : "Try a request from a different sample customer."}
                      </small>
                      <button onClick={() => act({ type: sample.pending ? "confirmInterest" : "interest" })}>
                        {sample.pending ? "Simulate non-buyer YES" : "Simulate “Tell me next time”"}
                      </button>
                    </>
                  )}
                  {!facts && refunded && s.available === 1 && !closed && (
                    <button onClick={() => act({ type: "resell" })}>Resell to another test buyer</button>
                  )}
                  {facts && !busy && <ShareCard sample={sample} />}
                </div>
              </section>
            )}
          </fieldset>
        )}
        {offer && (
          <a className={css.back} href={offer.back}>
            ← Back to food feed
          </a>
        )}
        <footer>Saved in this browser only. Use the same tab for buyer, cashier and creator.</footer>
      </div>
    </main>
  );
}
