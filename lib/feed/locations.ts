import type { RestaurantSlide } from "./model";

// Browsing markets, with approximate civic centers for city-based discovery.
// One source for the selector, distance calculations and valid preferences.
export const states = [{id:"TX", name:"Texas"}] as const;
export const metros = [
  {id:"dfw",state:"TX",name:"Dallas–Fort Worth",hub:"dallas"},
  {id:"austin",state:"TX",name:"Austin",hub:"austin"},
  {id:"houston",state:"TX",name:"Houston",hub:"houston"},
  {id:"san-antonio",state:"TX",name:"San Antonio",hub:"san-antonio"},
] as const;
export type Point = {lat:number; lng:number};
type Metro = typeof metros[number];
export type City = Point & {slug:string; name:string; metro:Metro["id"]};
function city(metro:City["metro"],name:string,lat:number,lng:number):City {
  return {metro,name,lat,lng,slug:name.toLowerCase().replaceAll(" ","-")};
}
export const cities = [
  city("dfw","Frisco",33.1507,-96.8236),city("dfw","Prosper",33.2362,-96.8011),
  city("dfw","McKinney",33.1972,-96.6398),city("dfw","Plano",33.0198,-96.6989),
  city("dfw","Celina",33.3246,-96.7844),city("dfw","Little Elm",33.163,-96.938),
  city("dfw","Allen",33.1032,-96.67),city("dfw","Dallas",32.7767,-96.797),
  city("dfw","Fort Worth",32.7555,-97.3308),city("dfw","Arlington",32.7357,-97.1081),
  city("austin","Austin",30.2672,-97.7431),city("austin","Round Rock",30.5083,-97.6789),
  city("austin","Cedar Park",30.5052,-97.8203),
  city("houston","Houston",29.7604,-95.3698),city("houston","Katy",29.7858,-95.8245),
  city("houston","Sugar Land",29.6197,-95.6349),
  city("san-antonio","San Antonio",29.4241,-98.4936),city("san-antonio","New Braunfels",29.703,-98.125),
];
export const findCity=(slug:unknown)=>cities.find(c=>c.slug===slug);
export const metroOf=(c:City)=>metros.find(m=>m.id===c.metro)!;
export const RANGE_COOKIE="p1a_range";
export const ranges=["5","10","metro"] as const;
export type Range=typeof ranges[number];
export type Place={city:City;range:Range;source:"saved"|"estimate"|"default"|"device";point?:Point};
export function miles(a:Point,b:Point){
  const rad=Math.PI/180;
  const h=Math.sin((b.lat-a.lat)*rad/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((b.lng-a.lng)*rad/2)**2;
  return 3958.76*2*Math.asin(Math.sqrt(Math.min(h,1)));
}
export function closest(point:Point) {
  const nearest=cities.reduce((a,b)=>miles(point,a)<miles(point,b)?a:b);
  return miles(point,nearest)<=25?nearest:undefined;
}
export function distanceTo(slide:RestaurantSlide,place:Place){
  const {lat,lng}=slide.restaurant;
  return lat===null||lng===null?Infinity:miles(place.point??place.city,{lat,lng});
}
export function nearby(slides:readonly RestaurantSlide[],place:Place) {
  return slides.filter(s=>findCity(s.area.slug)?.metro===place.city.metro&&
    (place.range==="metro"||distanceTo(s,place)<=Number(place.range)))
    .sort((a,b)=>distanceTo(a,place)-distanceTo(b,place));
}

// Only sufficiently precise fixes qualify as personal distances. Browser
// accuracy is in meters. Keep the fix in the current client visit only.
export function devicePlace(coords:Pick<GeolocationCoordinates,"latitude"|"longitude"|"accuracy">,range:Range):Place|undefined{
  const {latitude:lat,longitude:lng,accuracy}=coords;
  if(![lat,lng,accuracy].every(Number.isFinite)||Math.abs(lat)>90||Math.abs(lng)>180||
    accuracy<0||accuracy>150)return;
  const city=closest({lat,lng});
  if(city)return {city,range,source:"device",point:{lat,lng}};
}

// A radius and every mileage label in that result must share one origin.
// On a shared dish without a radius, ignore unrelated network markets.
export function distanceOrigin(viewer:Place|undefined,browsing?:City,search?:Place):Place|undefined {
  if(search)return search;
  if(viewer&&browsing&&(viewer.source==="default"||
     viewer.source==="estimate"&&viewer.city.metro!==browsing.metro))
    return {source:"default",range:viewer.range,city:browsing};
  return viewer;
}

export function distanceLabel(slide:RestaurantSlide,viewer:Place,compact=false) {
  const n=distanceTo(slide,viewer);
  if(!Number.isFinite(n))return "";
  const area=viewer.source==="estimate"&&viewer.point;
  const distance=area?(n<1?"<1 mi":"~"+Math.round(n)+" mi"):(n<0.1?"<0.1 mi":"~"+n.toFixed(1)+" mi");
  if(compact)return distance;
  if(area)return distance+" from your area";
  if(viewer.source==="device"&&viewer.point)return distance+" from you";
  return distance+" from central "+viewer.city.name;
}
