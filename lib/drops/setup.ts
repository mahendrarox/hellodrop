import { quote, type Tax } from "../money/calculator";

export const allergens = ["Milk","Egg","Wheat","Soy","Peanut","Tree nut","Fish","Shellfish","Sesame","None declared"] as const;
export type Allergen = typeof allergens[number];
export type Draft = {
  restaurant:string; name:string; contents:string; feeds:string; contains:Allergen[];
  price:string; stock:string; unit:string; plural:string; limit:string;
  date:string; start:string; end:string; prep:string; phone:string;
  tax:string; mode:Tax["mode"]; remitter:"restaurant"|"helloDrop";
};
export const empty:Draft = {
  restaurant:"", name:"", contents:"", feeds:"", contains:[],
  price:"", stock:"", unit:"order", plural:"orders", limit:"4",
  date:"", start:"", end:"", prep:"", phone:"",
  tax:"", mode:"added", remitter:"restaurant"
};

export function toggle(values:Allergen[], value:Allergen):Allergen[] {
  if (values.includes(value)) return values.filter(v=>v!==value);
  return value==="None declared" ? [value] : [...values.filter(v=>v!=="None declared"),value];
}
const clock = new Intl.DateTimeFormat("en-US", {
  timeZone:"America/Chicago", year:"numeric", month:"2-digit", day:"2-digit",
  hour:"2-digit", minute:"2-digit", hourCycle:"h23"
});
// A wall time must select exactly one instant. Never guess in the fall DST overlap.
export function instant(date:string, time:string) {
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || !/^\d\d:\d\d$/.test(time)) return null;
  const wall = date+"T"+time;
  const base = Date.parse(wall+":00Z");
  if(!Number.isFinite(base)) return null;
  const matches = [5,6].map(hours=>base+hours*3600000).filter(ms=>{
    const p=Object.fromEntries(clock.formatToParts(ms).map(part=>[part.type,part.value]));
    return p.year+"-"+p.month+"-"+p.day+"T"+p.hour+":"+p.minute===wall;
  });
  return matches.length===1 ? matches[0] : null;
}
function whole(s:string,min:number,max:number) {
  return /^(?:0|[1-9]\d*)$/.test(s) && +s>=min && +s<=max;
}
export function latestCutoff(d:Draft) {
  const start=instant(d.date,d.start);
  return start!==null && whole(d.prep,0,1440) ? start-(Number(d.prep)+15)*60000 : null;
}
export function priceFor(d:Draft,qty:number) {
  if (!whole(d.price,5,200) || !whole(d.limit,1,4) || !Number.isInteger(qty) ||
      qty<1 || qty>Number(d.limit) || !/^\d{1,3}(\.\d{1,2})?$/.test(d.tax) || +d.tax>100) return null;
  const [pct,frac=""]=d.tax.split(".");
  return quote(+d.price*100,qty,{rate:Number(pct)*100+Number(frac.padEnd(2,"0")),mode:d.mode});
}
export function issues(d:Draft,now:number) {
  const name=d.name.trim(), cutoff=latestCutoff(d), end=instant(d.date,d.end);
  return [
    !d.restaurant.trim() ? "Enter a restaurant." :
    !name || name.length>28 || name.split(/\s+/).length>4 || /[$!]/.test(name) || name.toUpperCase()===name ?
      "Use a short Drop name in mixed case, up to four words, without a price or exclamation mark." :
    !d.contents.trim() ? "List the items and portions." :
    !whole(d.feeds,1,999) ? "Enter a whole number of people served." :
    !d.contains.length ? "Choose allergens or explicitly select None declared." : "",
    !whole(d.price,5,200) ? "Use a whole-dollar price from $5 to $200." :
    !whole(d.stock,5,500) ? "Enter a batch of 5 to 500 units." :
    !d.unit.trim() || !d.plural.trim() ? "Enter both unit labels." :
    !whole(d.limit,1,4) ? "Choose a limit of 1 to 4 per phone." : "",
    cutoff===null || end===null ? "Use valid Central times and 0–1,440 minutes of prep. Avoid repeated or missing hours." :
    end<=instant(d.date,d.start)! ? "Pickup must end after it starts." :
    cutoff<=now ? "Choose a later pickup so there is time to claim and prepare." :
    !/^(?:\+?1[ .-]?)?(?:\(\d{3}\)|\d{3})[ .-]?\d{3}[ .-]?\d{4}$/.test(d.phone.trim()) ? "Enter a US pickup phone number." : "",
    !/^\d{1,3}(\.\d{1,2})?$/.test(d.tax) || +d.tax>100 ? "Enter a sample tax rate, 0 to 100, with up to two decimal places." : ""
  ];
}
