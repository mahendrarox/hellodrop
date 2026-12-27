// Validate only what was written. Never invent copy or infer a different pickup day.
type Fields={occasion?:string;date:string;feeds:string};
const days=["sun","mon","tue","wed","thu","fri","sat"];
const counts="zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split(" ");
const number="(?:[0-9]+|"+counts.join("|")+"|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|dozen)";
// Bind ranges to serving phrases, so a score or a date elsewhere is harmless.
// Reject unsupported compound counts as a whole, never just compare one end.
const compound=number+"\\b(?:[ -]+(?:hundred|thousand|one|two|three|four|five|six|seven|eight|nine|dozen)\\b)?";
const count=compound+"(?:\\s*(?:[-–—+&/]|to\\b|and\\b)\\s*"+number+"\\b|\\s*\\+)?";
const before="for|feeds?|serves?|seats?|(?:family|party|table|group|crew|crowd|team|dinner|household) of|servings?|party size|group size";
const after="people|guests?|persons?|pax|diners?|servings?|adults?|kids?|friends?|children|portions?|seats?|serves|plates?|eaters?";
const people=new RegExp("\\b(?:"+before+")\\s*[:=]?\\s*("+count+")|\\b("+count+")[ –—-]*(?:"+after+")\\b","gi");
const single=new RegExp("^"+number+"$","i");
const weekdays=/\b(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday)s?\b/gi;
// Recognize short names in calendar and meal contexts, not in names or
// hyphenated adjectives such as "Mon Cheri" and "sun-dried".
const shortDays=/\b(?:sun|mon|tues?|weds?|thu(?:rs?)?|fri|sat)\b(?=\s*(?:$|[.,:;·/|&–—]|-(?=\s*(?:sun|mon|tue|weds?|thu|fri|sat|\d))|\d|morning\b|noon\b|afternoon\b|evening\b|night\b|breakfast\b|brunch\b|lunch\b|dinner\b|supper\b|pickup\b|game\b|feast\b|party\b|special\b|family\b|date\b|celebration\b|gathering\b|takeout\b|only\b|and\b))/gi;

// Match common offers, including written quantities. A time is not a price.
const multiBuy=new RegExp("\\b"+number+"\\s*for\\s*"+number+"\\b","i");
const priceLead=new RegExp("\\b(?:starts? at|starting at|from|priced? at|price|only|just|costs?|save|take|off|under) (?:up to )?"+number+"\\b","i");
const priceOff=new RegExp("\\b"+number+"\\s*(?:off|percent|each)\\b","i");
function hasPromotion(line:string){
  const currency=/\p{Sc}|\b(?:usd|dollars?|bucks?|cents?|eur|gbp|inr)\b|\d+\.\d+|\d(?:usd|eur|gbp|inr|dollars?|bucks?|cents?)\b|\b(?:usd|eur|gbp|inr)\d/iu;
  if(currency.test(line)||line.includes("%"))return true;
  // Remove only the descriptor, so a second promotional "free" still fails.
  const promo=line.replace(/[\s‐‑–—-]+/g," ")
    .replace(/\b(?:gluten|dairy|nuts?|peanuts?|egg|soy|fat|lactose|wheat|sesame|shellfish|fish|allergen|sugar|caffeine|alcohol|sodium|salt|stress|meat|worry) free\b/gi,"")
    .replace(/\b(?:from|starts? at|starting at) \d{1,2}(?::\d{2})? *(?:a\.?m|p\.?m)\b/gi,"")
    .replace(/\b(?:just|only) (?:one night|(?:two|2) of us|(?:one|two|three|four) (?:days?|hours?) left)\b/gi,"")
    .replace(/\s*[:=]\s*/g," ").replace(/ +/g," ");
  const sale=/\b(?:sales?|clearance|cheap(?:er|est)?|bargains?|reduc(?:e[ds]?|ing|tions?)|slash(?:ed|ing|es)? prices?|prices? slash(?:ed|ing|es)?|mark ?downs?|marked down|early bird|happy hours?|freebies?|on the house|no (?:charge|cost)|low(?:est)? price|price (?:cuts?|drops?)|special pric(?:e|ing)|money off|cash ?back|price match)\b/i;
  const discount=/\b(?:percent(?:age)? off|bogo[f]?|discount(?:s|ed|ing)?|deal(?:s|ing)?|half (?:off|price)|offer(?:s|ed|ing|ings)?|vouchers?|rebates?|coupons?|promo(?:tions?|tional| code)?|sav(?:ers?|es|ed|ings?)|free|complimentary)\b/i;
  const numericPrice=/\b(?:price|only|just|costs?|save|take|off|from|under)\s*(?:up to\s+)?\d/i;
  return numericPrice.test(promo)||priceLead.test(promo)||priceOff.test(promo)||multiBuy.test(promo)||
    sale.test(promo)||discount.test(promo)||/\bbuy\b.*\bget\b/i.test(promo);
}

export function occasionError({occasion="",date,feeds}:Fields){
  if(occasion.length>32||/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(occasion))return "Use one line of 32 characters or fewer.";
  const line=occasion.normalize("NFKC").trim();
  if(!line)return "";
  if(hasPromotion(line))
    return "Leave prices, discounts and promotions out of the occasion.";
  if(/[!‼❗❕⁉⁈]/u.test(line))return "Leave out exclamation marks.";
  if(line.toUpperCase()===line&&line.toLowerCase()!==line)return "Use mixed case for the occasion.";
  if(date){
    // Pickup is a Central calendar date, not an instant in the viewer's zone.
    const day=days[new Date(date+"T12:00:00Z").getUTCDay()];
    const named=[...line.matchAll(weekdays),...line.matchAll(shortDays)];
    if(named.some(([word])=>word.slice(0,3).toLowerCase()!==day)||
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
      if(!single.test(raw))return "Match the occasion to the number of people served.";
      const n=/^\d+$/.test(raw)?Number(raw):raw==="dozen"?12:counts.indexOf(raw);
      if(n<0)return "Use digits for the number of people.";
      if(n!==Number(feeds))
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
