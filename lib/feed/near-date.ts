/** A weekday alone is clear for the next six days. Later than that, say the date too:
 * "Thu, 6:30–7:15 PM" becomes "Thu, Jan 14, 6:30–7:15 PM". */
export function withDate(text:string,at:number,now:number,zone:string){
  const name=(options:Intl.DateTimeFormatOptions)=>new Intl.DateTimeFormat("en-US",{timeZone:zone,...options}).format(at);
  if(!Number.isFinite(at)||!Number.isFinite(now)||at-now<=6*86400000)return text;
  const date=name({month:"short",day:"numeric"}),day=name({weekday:"short"});
  return text.includes(date)?text:text.replace(new RegExp("^"+day+",? "),day+", "+date+", ");
}
