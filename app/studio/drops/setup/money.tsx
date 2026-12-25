import {useState} from "react";
import {average,previewMoney} from "../../../../lib/drops/money-preview";
import type {Saved} from "../../../../lib/drops/studio-db";
import s from "./setup.module.css";

const money=(n:number)=>(n<0?"−":"")+"$"+(Math.abs(n)/100).toFixed(2);
const rows=[
  ["payments","Customer pays"],["tax","Tax"],["restaurant","Restaurant gets"],
  ["influencer","Influencer gets"],["stripe","Stripe"],["helloDrop","HelloDrop keeps"]
] as const;

export function Money({saved}:{saved:Saved}){
  const [kind,choose]=useState<"new"|"returning">("new");
  const d=saved.draft, result=previewMoney(d,kind);
  if(!result)return <p>Finish the sale and money fields to see the split.</p>;
  const {one,batch,refund,breakEven,lastCovered}=result;
  const other=kind==="new"?"returning":"new";
  const alternative=previewMoney(d,other)!;
  return <article className={s.split} data-testid="money-preview">
    <small>Saved draft · v{saved.revision}</small>
    <h2>Money preview</h2>
    <p>{d.name} · {d.stock} {d.plural} at {money(+d.price*100)}</p>
    <div className={s.segment}>
      <button aria-pressed={kind==="new"} onClick={()=>choose("new")}>New customers</button>
      <button aria-pressed={kind==="returning"} onClick={()=>choose("returning")}>Returning</button>
    </div>
    <table><thead><tr><th>Breakdown</th><th>Average per order</th><th>Full batch</th></tr></thead>
      <tbody>{rows.map(([key,label])=><tr key={key}><th scope="row">{label}</th>
        <td>{money(average(batch[key],+d.stock))}</td><td>{money(batch[key])}</td></tr>)}</tbody></table>
    <aside><b>Break-even</b> · {breakEven===null?"Not reached within this batch":breakEven+(breakEven===1?" order":" orders")}
      {lastCovered!==null&&lastCovered<+d.stock&&". Losses start at "+(lastCovered+1)+" orders."}</aside>
    {one.helloDrop<0&&<p role="alert">HelloDrop loses money on a small batch. Selling only one {d.unit} costs HelloDrop {money(-one.helloDrop)}.</p>}
    {batch.helloDrop<0&&<p role="alert">HelloDrop loses money on the full batch. The loss is {money(-batch.helloDrop)}.</p>}
    {(alternative.one.helloDrop<0||alternative.batch.helloDrop<0)&&<p role="alert">HelloDrop loses money on {other} customers. Select {other==="new"?"New customers":"Returning"} to see the loss.</p>}
    <p>Averages divide full-batch totals by {d.stock} orders and round to cents. {d.feeMode==="drop"&&"The "+money(batch.charged)+" restaurant fee is counted once for the entire Drop."}</p>
    <p>One {d.unit} per order. All orders are picked up and attributed to an influencer. Stripe estimate is 2.9% + $0.30 per payment.</p>
    <p>Restaurant gets food proceeds after fees. {d.remitter==="restaurant"?"The restaurant also receives the tax separately for remittance.":"HelloDrop remits the tax."} Any fee above available food proceeds is waived.</p>
    <p>On one restaurant refund, {d.refundStripe==="restaurant"?"the restaurant":"HelloDrop"} covers {money(refund.stripe)} in Stripe fees.</p>
  </article>;
}
