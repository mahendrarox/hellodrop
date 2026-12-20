"use client";
import {useState} from "react";
import styles from "./settlement.module.css";
import {LogoLockup} from "../logo-lockup";
type Phase="failed"|"cleared"|"completed";
const dollars=new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"});
const money=(cents:number)=>dollars.format(cents/100);
export function SettlementPreview(){
  const [phase,setPhase]=useState<Phase>("failed");
  const [next,setNext]=useState(false);
  const [alerts,setAlerts]=useState(false);
  const gross=25000,refunds=next?0:5000,eligible=gross-refunds;
  const fee=Math.round(eligible*15/100),debit=next?2125:0;
  const completed=next||phase==="completed";
  return <main className={styles.page}>
    <div className={styles.body}>
      <header className={styles.header}>
        <div style={{width:60}}><LogoLockup/></div>
        <div><strong>Sample restaurant</strong><div>Prosper, TX</div></div>
        <button onClick={()=>window.print()}>Print statement</button>
      </header>
      <div className={styles.notice}>Staging simulation · No money or messages sent</div>
      <h1>Run settlement</h1>
      <div className={styles.tabs} role="group" aria-label="Sample runs">
        <button aria-pressed={!next} onClick={()=>setNext(false)}>Dec 12 · Family Biryani</button>
        <button aria-pressed={next} onClick={()=>setNext(true)}>Dec 19 · Family Biryani</button>
      </div>
      <div className={styles.grid}>
        <section aria-label="Restaurant statement">
          <div className={styles.hero}><span>Restaurant payout</span><strong>{money(eligible-fee-debit)}</strong>
            <small>{next?"Dec 19":"Dec 12"} · 10 units at $25.00</small></div>
          <dl>
            <div><dt>Gross sales</dt><dd>{money(gross)}</dd></div>
            <div><dt>Completed refunds</dt><dd>{money(-refunds)}</dd></div>
            <div><dt>Eligible sales</dt><dd>{money(eligible)}</dd></div>
            <div><dt>Commission · 15%</dt><dd>{money(-fee)}</dd></div>
            {next&&<div><dt>Dec 12 refund adjustment</dt><dd>{money(-debit)}</dd></div>}
          </dl>
          <details open><summary>Covered by HelloDrop</summary><dl>
            <div><dt>Processing</dt><dd>$10.30</dd></div><div><dt>Creator fees</dt><dd>$0.00</dd></div>
            <div><dt>Chargebacks</dt><dd>$0.00</dd></div>
          </dl></details>
        </section>
        <aside>
          <section aria-label="Transfer status">
            <h2>{completed?"Completed":phase==="failed"?"Transfer failed":"Ready to retry"}</h2>
            <p role="status">{completed?"Sample transfer recorded once.":phase==="failed"?"Check the provider record before retrying.":"Provider confirmed no money moved. The same settlement ID will be reused."}</p>
            <small>Settlement ID · {next?"SAMPLE-1219":"SAMPLE-1212"}</small>
            {completed?<p>Reference · {next?"SIM-1219":"SIM-1212"}</p>:
              <button className={styles.action} onClick={()=>setPhase(phase==="failed"?"cleared":"completed")}>
                {phase==="failed"?"Reconcile sample transfer":"Retry sample transfer"}</button>}
          </section>
          <section aria-label="Run checks">
            <h2>Run checks</h2>
            <dl><div><dt>Final pickup count</dt><dd>{next?10:8}</dd></div>
              <div><dt>Refunds pending</dt><dd>0</dd></div>
              <div><dt>Provider records</dt><dd>Matched</dd></div></dl>
            <button onClick={()=>setAlerts(true)} disabled={alerts}>Simulate failed job</button>
            {alerts&&<p role="status">Test admin received simulated SMS and email.</p>}
          </section>
          <p className={styles.gate}>Live payments off · Owner review pending</p>
        </aside>
      </div>
    </div>
  </main>;
}
