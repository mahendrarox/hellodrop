// Validate only what was written. Never invent copy or infer a different pickup day.
type Fields={occasion?:string;date:string;feeds:string};
const days=["sun","mon","tue","wed","thu","fri","sat"];
const counts="zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split(" ");
const number="(?:[0-9]+|"+counts.join("|")+"|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|dozen)";
const people=new RegExp("\\b(?:for|feeds?|serves?|seats?|of|serving|servings?|party size|group size)\\s*[:=]?\\s*("+number+")\\b|\\b("+number+")[ +–—-]*(?:people|guests?|persons?|pax|diners?|servings?|adults?|kids?|friends?|children|portions?|seats?|serves|plates?|eaters?)\\b","gi");
const range=new RegExp("\\b"+number+"\\s*(?:[-–—+&]|to\\b|and\\b)\\s*"+number+"\\b|\\b"+number+"\\s*\\+","i");
export function occasionError({occasion="",date,feeds}:Fields){
  if(occasion.length>32||/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(occasion))return "Use one line of 32 characters or fewer.";
  const line=occasion.normalize("NFKC").trim();
  if(!line)return "";
  // Preserve descriptive compounds such as "gluten-free" while refusing
  // prices, incentives and offers. Human review still owns the exact wording.
  const promo=line.replace(/\b(?:gluten|dairy|nut|sugar|stress|meat|worry)[- ]free\b/gi,"").replace(/[-–—]/g," ");
  const currency=/\p{Sc}|\b(?:usd|dollars?|bucks?|cents?|eur|gbp|inr)\b|\d+\.\d+|\d(?:usd|eur|gbp|inr|dollars?|bucks?|cents?)\b|\b(?:usd|eur|gbp|inr)\d/iu;
  const price=/\b(?:price|only|just|costs?|save|take|off)\s*(?:up to\s+)?[:=]?\s*\d|\d+\s*(?:off|percent|each)\b/i;
  const discount=/%|\b(?:percent(?:age)? off|bogo[f]?|discounts?|deals?|half (?:off|price)|on sale|special offers?|coupons?|promo(?:tions?| code)?|savings?|free|complimentary|(?:two|2) for (?:one|1))\b/i;
  if(currency.test(line)||price.test(promo)||discount.test(promo)||/\bbuy\b.*\bget\b/i.test(promo))
    return "Leave prices, discounts and promotions out of the occasion.";
  if(/[!‼❗❕⁉⁈]/u.test(line))return "Leave out exclamation marks.";
  if(line.toUpperCase()===line&&line.toLowerCase()!==line)return "Use mixed case for the occasion.";
  if(date){
    // Pickup is a Central calendar date, not an instant in the viewer's zone.
    const day=days[new Date(date+"T12:00:00Z").getUTCDay()];
    const named=line.match(/\b(?:sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?)s?\b/gi)??[];
    if(named.some(word=>word.slice(0,3).toLowerCase()!==day)||
       (/\bnew year['’]?s eve\b/i.test(line)&&!date.endsWith("-12-31"))||
       (/\bnew year['’]?s day\b/i.test(line)&&!date.endsWith("-01-01"))||
       (/\bchristmas eve\b/i.test(line)&&!date.endsWith("-12-24"))||
       (/\bchristmas day\b/i.test(line)&&!date.endsWith("-12-25")))
      return "Match the occasion to the pickup date.";
  }
  // A partial draft can be typed in any order. Approval requires both fields.
  if(feeds){
    // Numbers outside a headcount can identify an event ("Game 7", "July 4th").
    const headcounts=line.replace(/\b(?:for|feeds?|serves?)\s*[-–—]\s*/gi,"for ").replace(/\b(?:feeds?|serves?|for)\s+(?:up to|about|around|approx\.?)\s+/gi,"for ");
    for(const match of headcounts.matchAll(people)){
      const raw=(match[1]??match[2]).toLowerCase();
      const n=/^\d+$/.test(raw)?Number(raw):raw==="dozen"?12:counts.indexOf(raw);
      if(n<0)return "Use digits for the number of people.";
      if(n!==Number(feeds)||range.test(line)||/\b(?:twenty|hundred)[ -]+[a-z]+/i.test(line))
        return "Match the occasion to the number of people served.";
    }
  }
  return "";
}

export function dropTitle({name,occasion}:{name:string;occasion?:string}){
  return occasion?.trim()?occasion.trim()+" · "+name:name;
}
export function newDropText(name:string,occasion:string|undefined,url:string){
  return "HelloDrop: "+dropTitle({name,occasion})+" is live. "+url+" Reply STOP to opt out";
}
