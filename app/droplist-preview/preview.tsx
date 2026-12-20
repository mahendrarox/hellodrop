"use client";

import { useState } from "react";
import { LogoLockup } from "../logo-lockup";
import {
  checkoutLabel,
  passLabel,
  passPrompt,
  privacy,
  prompt,
  soldOutCopy,
  splitDisclosureForLinks,
  stoppedCopy,
  terms,
} from "../../lib/droplist/copy";
import css from "./preview.module.css";

function Disclosure() {
  const { pre, between, post } = splitDisclosureForLinks();
  return (
    <p className={css.small}>
      {pre}
      {between && (
        <>
          <a href="/terms">{terms}</a>
          {between}
          <a href="/privacy">{privacy}</a>
        </>
      )}
      {post}
    </p>
  );
}

const examples = {
  checkout: ["Checkout", "Family biryani", "Spice Table · Prosper", "Show sample pass"],
  follow: ["Sold out", "Spice Table", soldOutCopy, "Tell me next time"],
  area: ["Change area", "Prosper → Frisco", "Your existing DropList stays the same.", "Change area"],
} as const;
type Example = keyof typeof examples;

export function DropListPreview() {
  const [example, setExample] = useState<Example>("checkout");
  const [reset, setReset] = useState(0);
  return (
    <main className={css.page}>
      <div className={css.wrap}>
        <header>
          <div style={{ width: 64 }}>
            <LogoLockup />
          </div>
          <span>DropList preview</span>
          <button onClick={() => setReset((n) => n + 1)}>Reset</button>
        </header>
        <p className={css.notice}>Sample only · No texts or payments</p>
        <div className={css.tabs} role="group" aria-label="Sample flows">
          {(Object.keys(examples) as Example[]).map((key) => (
            <button key={key} aria-pressed={key === example} onClick={() => setExample(key)}>
              {examples[key][0]}
            </button>
          ))}
        </div>
        <Sample key={example + reset} example={example} />
      </div>
    </main>
  );
}

// In-memory illustration only. No public form endpoint or device storage.
function Sample({ example }: { example: Example }) {
  const [checked, setChecked] = useState(false);
  const [phase, setPhase] = useState<"form" | "off" | "pending" | "confirmed">("form");
  const [stopped, setStopped] = useState(false);
  const [error, setError] = useState(false);
  const [fail, setFail] = useState(false);
  const [, title, line, button] = examples[example];
  const checkout = example === "checkout",
    joining = checked || example === "follow";
  const joined = phase === "confirmed" && !stopped;
  function submit() {
    if (fail) {
      setError(true);
      return;
    }
    setError(false);
    setPhase(joining ? "pending" : "off");
  }
  return (
    <>
      <section className={css.card}>
        <div className={css.eyebrow}>{checkout ? "Friday · 6–8 PM" : examples[example][0]}</div>
        <h1>{title}</h1>
        <p>{line}</p>
        {phase === "form" ? (
          <>
            <label className={css.number}>
              Sample mobile number
              <input type="tel" readOnly value="(214) 555-0100" />
            </label>
            {example !== "follow" && (
              <label className={css.check}>
                <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
                {checkout ? checkoutLabel : "Also get texts for Frisco"}
              </label>
            )}
            <Disclosure />
            <button className={css.primary} onClick={submit}>
              {button}
            </button>
            {error && (
              <p role="alert">
                We couldn’t save that. Nothing was sent. Turn off the sample failure and try again.
              </p>
            )}
          </>
        ) : (
          <div role="status">
            {checkout && <strong>Your sample pass is ready</strong>}
            {example === "area" && <strong>Now browsing Frisco</strong>}
            <p className={css.state}>
              <span aria-hidden="true">{joined ? "♥" : "♡"}</span>
              {stopped
                ? "Texts paused"
                : phase === "pending" && !checkout
                  ? "Check your texts to confirm"
                  : phase === "off"
                    ? "DropList is off"
                    : passLabel[phase]}
            </p>
            {joined && (
              <p>
                {checkout
                  ? "Prosper and Spice Table"
                  : example === "area"
                    ? "Frisco added"
                    : "Following Spice Table"}
              </p>
            )}
            {stopped && <p>{stoppedCopy}</p>}
          </div>
        )}
      </section>
      {phase === "form" ? (
        <label className={css.check}>
          <input type="checkbox" checked={fail} onChange={(e) => setFail(e.target.checked)} />
          Simulate a failed save
        </label>
      ) : (
        <section className={css.inbox} aria-label="Sample inbox">
          <div className={css.eyebrow}>Sample inbox</div>
          {checkout && (
            <p>
              HelloDrop: Your pass is ready.
              {joining && (
                <>
                  <br />
                  {passPrompt}
                </>
              )}
            </p>
          )}
          {!checkout && <p>{joining ? prompt : "No confirmation requested."}</p>}
          {phase === "pending" && <button onClick={() => setPhase("confirmed")}>Reply YES</button>}
          {phase === "confirmed" && (
            <button onClick={() => setStopped(!stopped)}>{stopped ? "Reply START" : "Reply STOP"}</button>
          )}
        </section>
      )}
    </>
  );
}
