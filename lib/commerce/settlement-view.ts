import type {Report} from "./settlement";
const escape=(s:string)=>s.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const usd=(n:number)=>new Intl.NumberFormat("en-US",{currency:"USD",style:"currency"}).format(n/100);
const line=(name:string,cents:number,strong=false)=>`<div class="line${strong?" total":""}"><span>${escape(name)}</span><b>${usd(cents||0)}</b></div>`;
const count=(n:number,unit:string)=>n+" "+unit+(n===1?"":"s");
const style=`
*{box-sizing:border-box}body{margin:0;background:#f2f3ef;color:#19241f;font:15px/1.45 system-ui,sans-serif;font-variant-numeric:tabular-nums}
main{width:min(100%,690px);margin:28px auto;padding:0 16px}header,footer,.line,.title,nav{display:flex;align-items:center;justify-content:space-between;gap:12px}
header{margin-bottom:20px}strong{font-size:22px;letter-spacing:-1px}i{display:inline-block;background:#ff4b32;color:white;border-radius:10px 10px 3px 10px;width:30px;text-align:center;margin-right:7px}
small,label,footer,p{color:#52615a;font-size:13px}label{font-weight:650;letter-spacing:1.2px;text-transform:uppercase;font-size:11px}
article{background:white;border-radius:18px;border:1px solid #dfe4de;padding:28px;margin-bottom:16px;break-inside:avoid}
h1,h2,p{margin:0}h1{font-size:27px;line-height:1.25;letter-spacing:-.8px;margin:6px 0}h2{font-size:17px;margin:17px 0 6px}
.hero{background:#123e32;color:#fff;padding:18px 20px;border-radius:12px;margin:22px 0}.hero label,.hero small{color:#c7e2d6}
.big{font-size:42px;letter-spacing:-1.6px;font-weight:680}em{font-style:normal;font-weight:650;font-size:12px;background:#dff6e7;color:#12593a;padding:5px 10px;border-radius:20px}
.line{padding:7px 0}.line b{font-weight:540}.total{margin:5px 0;border-top:1px solid #dce2da;padding-top:12px;font-weight:700}.total b{font-weight:700}
.info{padding:14px 16px;background:#f5f6f3;border-radius:12px;margin-top:16px;font-size:14px}.info .line{padding:3px 0}
footer{border-top:1px dashed #c4ccc5;margin-top:20px;padding-top:14px;flex-wrap:wrap;overflow-wrap:anywhere}
button,select,summary,a{min-height:44px}a{display:inline-flex;align-items:center}button,select{background:#fff;border:1px solid #c6d0c9;padding:9px 14px;color:#1c3329;font:inherit;border-radius:9px;cursor:pointer}button:hover{background:#ecf6ef}
nav{margin-bottom:12px;flex-wrap:wrap}.loss{color:#ac301f}.good{color:#116544}summary{cursor:pointer;font-weight:650}details{margin-top:15px}
@media(max-width:515px){main{margin:16px auto;padding:0 10px}article{padding:18px}.hero{padding:15px}.line{font-size:14px}.big{font-size:36px}h1{font-size:23px}footer{gap:4px}header small{font-size:11px}}
@media print{nav,button{display:none}body{background:white}article{border:none;padding:0}main{margin:0 auto}.hero{background:white;color:#19241f;padding:0}.hero label,.hero small{color:#19241f}}
`;
function page(title:string,body:string){
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title} · HelloDrop</title><style>${style}</style>
  <main><header><strong><i>●</i>HelloDrop</strong><small>Local preview · Simulated funds</small></header>${body}</main></html>`;
}
// Separate document. No admin fields, claim credentials, creator identities or browser scripts.
export function statement(r:Report){
  if(r.state!=="completed")throw Error("A completed settlement is required");
  const fault=r.gross-r.refunds-r.commission+r.protection-r.adjustments-r.net;
  const pickup=new Intl.DateTimeFormat("en-US",{dateStyle:"medium",timeStyle:"short",timeZone:"America/Chicago"}).format(new Date(r.pickup));
  return page("Restaurant statement",`<article><label>Restaurant statement · USD</label>
    <h1>${escape(r.restaurant)}</h1><p>${escape(r.item)} · ${count(r.summary.units,"unit")} sold</p><p>Pickup ended ${pickup} CT</p>
    <div class="hero"><div class="title"><label>Net payout</label><em>✓ Simulated</em></div>
    <div class="big">${usd(r.net)}</div><small>${r.net===0?"No transfer required":"Settlement "+escape(r.id.slice(0,8).toUpperCase())}</small></div>
    ${line("Gross sales",r.gross)}${line("Completed refunds",-r.refunds)}${line("Eligible sales",r.gross-r.refunds,true)}
    ${line("HelloDrop commission · "+r.rate+"%",-r.commission)}
    ${r.protection?line("Refunds covered by HelloDrop",r.protection):""}${fault?line("Restaurant dispute adjustment",-fault):""}
    ${r.debits.map(d=>line("Prior run "+d.run.slice(0,8).toUpperCase(),-d.amount)).join("")}
    ${line("Restaurant payout",r.net,true)}
    <div class="info"><p>Covered by HelloDrop · Already accounted for</p>
    ${line("Payment processing",r.processing)}${line("Creator fees",r.creator_fees)}</div>
    <footer><span>Run ${escape(r.run_id.slice(0,8).toUpperCase())}</span><small>${escape(r.transfer_ref??"No transfer")}</small></footer></article>`);
}
export function adminView(reports:Report[],token?:string){
  const cards=reports.map(r=>{
    const s=r.summary;
    const revised=r.contribution-r.later_refunds-r.later_disputes+r.recoverable+r.creator_fees-r.current_creator;
    return `<article data-state="${r.state}"><div class="title"><label>Run ${escape(r.run_id.slice(0,8).toUpperCase())}</label><em>${r.state}</em></div>
      <h1>${escape(r.restaurant)}</h1><p>${escape(r.item)} · ${count(s.units,"unit")} · ${count(s.claims,"order")}</p>
      <h2>${r.gaps?r.gaps+(r.gaps===1?" discrepancy":" discrepancies"):r.matched?"Payments reconciled":"Reconciliation required"}</h2>
      ${line("Gross sales",r.live_gross)}${line("Completed refunds",-r.refunds-r.later_refunds)}
      ${line("Chargebacks",-r.chargebacks-r.later_disputes)}
      ${r.state==="pending"?"<p>Awaiting payout calculation</p>":`
      ${line("Restaurant share before prior offsets",-r.net-r.adjustments)}
      ${r.recoverable?line("Seller adjustments due or applied",r.recoverable):""}
      ${line("Processing",-r.processing)}${line("Creator cost",-r.current_creator)}${line("Other variable costs",-r.other_cost)}
      <div class="${revised<0?"loss":"good"}">${line("Run contribution",revised,true)}</div>
      <p>Before overhead. Prior adjustments belong to the original run.</p>
      <div class="info">${line("Prior deductions",-r.adjustments)}${line(r.state==="completed"?"Net payout":"Proposed payout",r.net)}</div>`}
      <details><summary>Run details</summary>${line("Projected per one-unit order",r.projected)}
        <p>${s.new_buyers} of ${s.buyers} buyers new · ${count(s.creator_claims,"creator order")} · ${count(s.pickups,"pickup")} · ${count(s.incidents,"incident")}</p>
        <p>${s.sold_out_seconds===null?"Did not sell out":"Sold out in "+Math.ceil(s.sold_out_seconds/60)+" minutes"} · ${count(r.attempts,"settlement attempt")}</p>
        <p>Paid orders by hour, Central time</p>
        ${Object.entries(s.paid_at?.reduce<Record<string,number>>((hours,stamp)=>{
           const key=new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",hour:"numeric",timeZone:"America/Chicago"}).format(new Date(stamp));
           hours[key]=(hours[key]??0)+1;return hours;
        },{})??{}).map(([hour,n])=>`<div class="line"><small>${escape(hour)}</small><meter min="0" max="${s.claims}" value="${n}" aria-label="Orders"></meter><b>${n}</b></div>`).join("")}</details>
      ${token?(r.state==="completed"?`<footer><a href="/statement/${r.run_id}">View restaurant statement</a></footer>`:
      `<footer><form method="post" action="/retry"><input type="hidden" name="token" value="${escape(token)}"><input type="hidden" name="run" value="${r.run_id}"><button>Reconcile and simulate payout</button></form></footer>`):""}</article>`;
  }).join("");
  return page("Settlement review",`<nav><h1>Settlements</h1><select aria-label="Settlement state" onchange="for(const a of document.querySelectorAll('article'))a.hidden=!!this.value&&a.dataset.state!==this.value">
    <option value="">All states</option>${["pending","sending","completed","failed"].map(x=>`<option>${x}</option>`).join("")}</select></nav>${cards}`);
}
