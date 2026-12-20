import {bestDrop,currentRun,readFeed,type Area,type FeedSnapshot,type FeedTables,type RestaurantSlide,type SlideDrop} from "./model";
export type View={snapshot:FeedSnapshot;index:number;selectedDrop:string;paused:boolean;area:Area};
export type RouteResult={kind:"view";view:View}|{kind:"redirect";path:string};
export function dropPath(slide:RestaurantSlide,entry:SlideDrop){
  return "/"+slide.area.slug+"/"+slide.restaurant.slug+"/"+entry.drop.slug;
}
export function selectedEntry(slide:RestaurantSlide,selection:Readonly<Record<string,string>>,now:number){
  return slide.drops.find(d=>d.drop.id===selection[slide.restaurant.id])??bestDrop(slide,now);
}
export function snapIndex(index:number,delta:number,length:number){
  return Math.max(0,Math.min(length-1,index+delta));
}
export function swipeAxis(dx:number,dy:number):"horizontal"|"vertical"|null{
  if(Math.max(Math.abs(dx),Math.abs(dy))<12)return null;
  return Math.abs(dx)>Math.abs(dy)?"horizontal":Math.abs(dy)>Math.abs(dx)?"vertical":null;
}
export function slideDelta(dx:number,dy:number){
  return Math.abs(dx)>=50&&Math.abs(dx)>Math.abs(dy)?(dx<0?1:-1):0;
}
export function previewRoute(tables:FeedTables,now:number,areaSlug:string,restaurantSlug?:string,dropSlug?:string,visitIds?:readonly string[]):RouteResult{
  const area=tables.areas.find(a=>a.slug===areaSlug);
  if(!area)return {kind:"redirect",path:"/?p1a=area-last"};
  const areaPath="/"+area.slug;
  let target:string|undefined;
  if(restaurantSlug||dropSlug){
    const restaurant=tables.restaurants.find(r=>r.area_id===area.id&&r.slug===restaurantSlug&&r.status==="active");
    if(!restaurant)return {kind:"redirect",path:areaPath};
    const drop=tables.drops.find(d=>d.restaurant_id===restaurant.id&&d.slug===dropSlug);
    if(!drop)return {kind:"redirect",path:areaPath};
    const available=(dropId:string)=>currentRun(tables.drop_runs.filter(r=>r.drop_id===dropId),now);
    if(drop.status==="retired"){
      const next=readFeed(tables,now,{areaId:area.id}).slides.find(s=>s.restaurant.id===restaurant.id);
      const replacement=tables.drops.find(d=>d.id===drop.redirect_drop_id&&d.restaurant_id===restaurant.id&&d.status==="active"&&available(d.id));
      return {kind:"redirect",path:replacement?areaPath+"/"+restaurant.slug+"/"+replacement.slug:next?dropPath(next,bestDrop(next,now)):areaPath};
    }
    if(drop.status!=="active"||!available(drop.id))return {kind:"redirect",path:areaPath};
    target=drop.id;
  }
  // The preview menu needs the full area even when All has seven slots.
  const snapshot=readFeed(tables,now,{areaId:area.id,targetDropId:target,visitIds,limit:Infinity});
  const first=snapshot.slides[0];
  return {kind:"view",view:{snapshot,index:first?0:-1,selectedDrop:first?(target??bestDrop(first,now).drop.id):"",paused:false,area}};
}
