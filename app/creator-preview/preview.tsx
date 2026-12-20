"use client";
import { useState } from "react";
import { LogoLockup } from "../logo-lockup";
import { kit, copyToClipboard } from "../../lib/creators/links";
import css from "./preview.module.css";
const sample = kit("marco", "taco-family-box", "TACO");
const root = "/creator-preview";
const taco = { slug: "taco", title: "Taco Family Box", area: "Frisco" };
const biryani = { slug: "biryani", title: "Family Biryani", area: "Prosper" };
const dimSum = { slug: "dim-sum", title: "Dim Sum Night", area: "Frisco" };
function Photo({ dish }: { dish: typeof taco }) {
  return (
    <div
      className={css.hero}
      style={{
        backgroundImage:
          "linear-gradient(transparent 18%,rgba(0,0,0,.88)), url('/p1a-fixtures/" + dish.slug + ".webp')",
      }}
    >
      <small>{dish.area} · Friday pickup</small>
      <h1>{dish.title}</h1>
    </div>
  );
}
function Landing({ bio }: { bio: boolean }) {
  const [other, setOther] = useState(false);
  const dish = other ? (bio ? dimSum : biryani) : taco;
  return (
    <section>
      <Photo dish={dish} />
      <div className={css.content}>
        <p>Sample referral · @marco · DFW</p>
        <p>Changing the dish or city within DFW keeps the original 24-hour clock.</p>
        <button onClick={() => setOther(!other)}>
          {other ? "Back to tacos" : bio ? "See Dim Sum Night" : "Browse Prosper"}
        </button>
        {dish === biryani && (
          <a className={css.action} href="/pass-preview">
            View sample biryani pass
          </a>
        )}
        <a href={root}>Back to creator preview</a>
      </div>
    </section>
  );
}
function Share() {
  const [tagged, setTagged] = useState(false),
    [notice, setNotice] = useState("");
  const copy = async (path: string) => {
    const link = window.location.origin + root + path;
    setNotice((await copyToClipboard(link)) ? "Sample link copied" : link);
  };
  return (
    <section>
      <Photo dish={taco} />
      <div className={css.content}>
        <strong>Creator pilot · @marco</strong>
        <div className={css.metrics}>
          <div>
            <b>$1.50</b>New customer
          </div>
          <div>
            <b>$0.75</b>Returning
          </div>
        </div>
        <p>
          One reward per eligible buyer and run, payable after pickup and reconciliation. The latest
          qualifying link gets up to 24 hours, ending at the first paid purchase.
        </p>
        {!tagged ? (
          <button className={css.action} onClick={() => setTagged(true)}>
            Get my link
          </button>
        ) : (
          <>
            <a href={root + sample.drop}>Open sample Drop link</a>
            <button onClick={() => copy(sample.drop)}>Copy drop link</button>
            <button onClick={() => copy(sample.page)}>Copy my page link</button>
            <div role="status">{notice}</div>
            <p>{sample.caption}</p>
            <p>{sample.dm}</p>
            <p>
              Use a Story sticker, your bio, a direct message or a comment keyword. Mark the post as a paid
              partnership. Switching browsers before sign-in can lose credit.
            </p>
            <button
              onClick={() => {
                setTagged(false);
                setNotice("");
              }}
            >
              Remove sample tag
            </button>
          </>
        )}
      </div>
    </section>
  );
}
function Earnings() {
  const [state, setState] = useState<"ready" | "review" | "retry" | "paid">("ready");
  return (
    <section>
      <div className={css.content}>
        <small>@marco · Sample week</small>
        <h1>Creator earnings</h1>
        <div className={css.metrics}>
          <div>
            <b>42</b>Link opens
          </div>
          <div>
            <b>9</b>Claims
          </div>
          <div>
            <b>7</b>Passes used
          </div>
        </div>
        <p>5 new buyers × $1.50 · $7.50</p>
        <p>2 returning × $0.75 · $1.50</p>
        <p>One pending and one held claim excluded.</p>
        <hr />
        <h2>{state === "paid" ? "Paid" : "Reconciled"} · $9.00</h2>
        <p>Manual payout simulation · Week 01</p>
        {state === "ready" && (
          <button className={css.action} onClick={() => setState("review")}>
            Simulate interrupted payout
          </button>
        )}
        {state === "review" && (
          <>
            <p>Outcome unknown. Retry locked.</p>
            <button onClick={() => setState("retry")}>Reconcile as unpaid</button>
          </>
        )}
        {state === "retry" && <button onClick={() => setState("paid")}>Mark paid · sample receipt</button>}
        {state === "paid" && <p role="status">Recorded once · test_week01</p>}
      </div>
    </section>
  );
}
export function CreatorPreview({ landing, rehearsal }: { landing: string; rehearsal: boolean }) {
  const [view, setView] = useState("Share");
  return (
    <main className={css.page}>
      <div className={css.wrap}>
        <header>
          <div style={{ width: 62 }}>
            <LogoLockup />
          </div>
          <span>Creator preview</span>
        </header>
        <p className={css.notice}>Sample only · No purchases, payouts or messages</p>
        {rehearsal && <a href="/rehearsal/@marco">Test a full order with @marco</a>}
        {rehearsal && <a href="/rehearsal/demand">Test a sold-out card</a>}
        {landing ? (
          <Landing bio={landing === "@marco"} />
        ) : (
          <>
            <nav>
              {["Share", "Earnings"].map((v) => (
                <button key={v} aria-pressed={view === v} onClick={() => setView(v)}>
                  {v}
                </button>
              ))}
            </nav>
            <div hidden={view !== "Share"}>
              <Share />
            </div>
            <div hidden={view !== "Earnings"}>
              <Earnings />
            </div>
          </>
        )}
      </div>
    </main>
  );
}
