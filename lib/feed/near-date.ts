/** A weekday alone is clear for the next six days. Later than that, say the date too:
 * "Thu, 6:30–7:15 PM" becomes "Thu, Jan 14, 6:30–7:15 PM". */
export function withDate(text:string,at:number,now:number,zone:string){
  const name=(options:Intl.DateTimeFormatOptions)=>new Intl.DateTimeFormat("en-US",{timeZone:zone,...options}).format(at);
  if(!Number.isFinite(at)||!Number.isFinite(now)||at-now<=6*86400000)return text;
  const date=name({month:"short",day:"numeric"}),day=name({weekday:"short"});
  return text.includes(date)?text:text.replace(new RegExp("^"+day+",? "),day+", "+date+", ");
}

/** Preview as live is a visual rehearsal, not permission to advance the clock.
 * Retain the actual deadline and never show LIVE after cutoff or at zero stock. */
export function previewAvailability(end:number,now:number,quantity:number,paid:number){
  const left=Math.max(0,quantity-paid);
  const closed=!Number.isFinite(end)||!Number.isFinite(now)||end<=now;
  const stock=closed?"Closed":left===0?"Sold out":left+" left";
  return {stock,left,closed,reading:closed||left===0?null:{end,ms:end-now}};
}
