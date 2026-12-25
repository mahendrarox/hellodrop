import { quietWhen,wholeDollars } from "./face";
import type { RestaurantSlide,SlideDrop } from "./model";
export const HOW_DROPS_WORK=[
  "Claim a drop before it runs out",
  "Pay once. The price is the whole price",
  "Show your pass at the restaurant",
] as const;
export const AREA_COOKIE="p1a_last_area";
export function areaKey(slug:unknown):"area-frisco"|"area-prosper"|undefined {
  return slug==="frisco"?"area-frisco":slug==="prosper"?"area-prosper":undefined;
}
export function sheetFacts(slide:RestaurantSlide,entry:SlideDrop,now:number) {
  const run=entry.run;
  return [
    {label:"Where",value:slide.restaurant.name+" · "+(run.studioPreview?slide.restaurant.address+", ":"")+slide.area.name},
    {label:"How",value:run.format==="pickup"?"Pickup":"Dine in"},
    {label:"When",value:quietWhen(run,now,slide.area.time_zone)},
    {label:"Price",value:run.studioPreview?.price??wholeDollars(run.price_cents)+" total. No fees."},
    ...(run.studioPreview?[
      {label:"Claims close",value:run.studioPreview.cutoff},
      {label:"Limit",value:run.max_units_per_phone+" per phone"}
    ]:[]),
  ];
}
export function sheetSwipe(dx:number,dy:number,direction:"up"|"down") {
  return (direction==="up"?-dy:dy)>=50 && Math.abs(dy)>Math.abs(dx);
}
/** Share the actual address only, never inject a checkout or invented URL.
 * Cancelling the native sheet must not put anything onto the clipboard. */
export async function shareCurrent(url:string,title:string,api:{share?:Navigator["share"];clipboard?:Pick<Clipboard,"writeText">}):Promise<"shared"|"copied"|"cancelled"|"unavailable"> {
  if(api.share) {
    try { await api.share({title,url});return "shared"; }
    catch(e) { if(e && typeof e==="object" && "name" in e && e.name==="AbortError")return "cancelled"; }
  }
  try { if(!api.clipboard)return "unavailable";await api.clipboard.writeText(url);return "copied"; }
  catch { return "unavailable"; }
}
