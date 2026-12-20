"use client";
import { useEffect, useRef, useState } from "react";
import type { PGlite } from "@electric-sql/pglite";
import { cardFacts } from "../../../lib/demand/report";
import { simulate, type DemoAction } from "../../../lib/rehearsal/demand";
import { LogoIcon } from "../../logo-icon";
import { connect } from "../local";
import { renderDemoCard } from "./card";
import css from "./preview.module.css";

type Sample = Awaited<ReturnType<typeof simulate>>;
export function ShareCard({ sample }: { sample: Sample }) {
  const [image, set] = useState<{ file: File; url: string; native: boolean }>();
  const [message, say] = useState("");
  const report = sample.report;
  const facts = cardFacts(report);
  useEffect(() => {
    let live = true,
      url = "";
    set(undefined);
    say("");
    renderDemoCard(report)
      .then((file) => {
        if (!live) return;
        url = URL.createObjectURL(file);
        const native = !!navigator.share && !!navigator.canShare?.({ files: [file] });
        set({ file, url, native });
      })
      .catch(() => {
        if (live) say("Couldn’t create the card. Reload to try again.");
      });
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [report]);
  if (!facts) return null;
  async function share() {
    if (!image?.native) return;
    try {
      await navigator.share({ files: [image.file] });
    } catch (error) {
      if ((error as Error).name !== "AbortError") say("Sharing is unavailable. Save the PNG instead.");
    }
  }
  return (
    <section aria-label="Sold-out card" className={css.export}>
      {image ? (
        <>
          <img
            src={image.url}
            alt={[
              "Demo",
              facts.restaurant,
              facts.area,
              facts.dish,
              "Sold out in " + facts.duration,
              facts.units,
              facts.interest,
            ]
              .filter(Boolean)
              .join(" · ")}
          />
          <div className={css.row}>
            {image.native && <button onClick={share}>Share card</button>}
            <a download={image.file.name} href={image.url}>
              Save PNG
            </a>
          </div>
        </>
      ) : (
        !message && <p>Preparing card…</p>
      )}
      {message && <p role="alert">{message}</p>}
    </section>
  );
}

export function DemandPreview({ schema }: { schema: string }) {
  const db = useRef<PGlite | null>(null),
    working = useRef(false);
  const [sample, set] = useState<Sample>(),
    [error, warn] = useState(""),
    [busy, lock] = useState(false);
  useEffect(() => {
    let live = true,
      close!: () => void;
    const stop = new Promise<void>((resolve) => {
      close = resolve;
    });
    const release = () => {
      live = false;
      db.current = null;
      close();
    };
    const resume = (e: PageTransitionEvent) => {
      if (e.persisted) location.reload();
    };
    const fail = () => {
      if (live) warn("Close any other demand preview and reload with browser storage enabled.");
    };
    window.addEventListener("pagehide", release);
    window.addEventListener("pageshow", resume);
    connect(
      schema,
      (d) => {
        if (!live) return;
        db.current = d;
        simulate(d, "load")
          .then((s) => {
            if (live) set(s);
          })
          .catch(fail);
      },
      stop,
      true,
    ).catch(fail);
    return () => {
      release();
      window.removeEventListener("pagehide", release);
      window.removeEventListener("pageshow", resume);
    };
  }, [schema]);
  async function act(action: DemoAction) {
    if (!db.current || working.current) return;
    working.current = true;
    lock(true);
    warn("");
    try {
      const d = db.current;
      const result = await simulate(d, action);
      await d.exec("CHECKPOINT");
      await d.syncToFs();
      set(result);
    } catch {
      set(undefined);
      warn("Couldn’t confirm this change. Reload to check the stored result.");
    } finally {
      working.current = false;
      lock(false);
    }
  }
  const d = sample?.report,
    facts = d && cardFacts(d);
  return (
    <main className={css.page}>
      <div className={css.wrap}>
        <header>
          <LogoIcon size={42} /> HelloDrop <span>Demand rehearsal</span>
        </header>
        <p>Simulated orders and replies, saved in this browser only.</p>
        {error ? (
          <p role="alert">{error}</p>
        ) : !d || !sample ? (
          <p role="status">Loading sample orders…</p>
        ) : (
          <div className={css.columns}>
            <section className={css.panel}>
              <p>
                {d.restaurant} · {d.area}
              </p>
              <h1>{d.dish}</h1>
              <div aria-live="polite">
                <h2>{facts ? "Sold out in " + facts.duration : d.units + " of " + d.quantity + " sold"}</h2>
                <progress value={d.units} max={d.quantity} aria-label="Paid units" />
                <dl>
                  {[
                    ["Paid trays", d.units + " / " + d.quantity],
                    ["Paid orders", d.orders],
                    ["Distinct buyers", d.buyers],
                    ["Trays sold in first 10 min", d.first_ten],
                    ["Confirmed next-Drop requests", d.requests],
                  ].map(([label, v]) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              {!d.units && (
                <p>
                  The sample batch opened about ten minutes ago. Sell the last tray to prepare the card.
                </p>
              )}
              <div className={css.actions}>
                {sample.pending ? (
                  <button disabled={busy} onClick={() => act("yes")}>
                    Simulate YES
                  </button>
                ) : facts ? (
                  <button disabled={busy} onClick={() => act("request")}>
                    Simulate “Tell me next time”
                  </button>
                ) : null}
                {!facts && d.units < d.quantity && (
                  <button disabled={busy} onClick={() => act("fill")}>
                    {d.units ? "Sell last tray" : "Simulate 24 paid trays"}
                  </button>
                )}
                {facts && (
                  <button className={css.secondary} disabled={busy} onClick={() => act("refund")}>
                    Refund last tray
                  </button>
                )}
              </div>
              <p>
                {sample.pending
                  ? "One reply pending. Only confirmed requests count."
                  : "Requests count verified non-buyers who asked about the next Drop."}
              </p>
            </section>
            {facts && !busy ? (
              <ShareCard sample={sample} />
            ) : (
              <div className={css.empty}>
                <img src="/p1a-fixtures/biryani.webp" alt="" />
                <span>
                  {busy
                    ? "Updating…"
                    : d.seconds !== null
                      ? "Reopened · card paused"
                      : "Card available at sell-out"}
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
