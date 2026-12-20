import {cities,closest,findCity,miles,ranges,type Place,type Point} from "./locations";
// Imported by the server page only. No external lookups with a visitor's IP.
import postalAreas from "./postal-areas.json";

function networkPoint(headers:Pick<Headers,"get">):Point|undefined {
  const lat=headers.get("x-vercel-ip-latitude"),lng=headers.get("x-vercel-ip-longitude");
  if(!lat||!lng||!/^\d{2}(?:\.\d+)?$/.test(lat)||!/^-\d{2,3}(?:\.\d+)?$/.test(lng))return;
  const point={lat:Number(lat),lng:Number(lng)};
  if(closest(point))return point;
}
function postalPoint(value:string|null):Point|undefined {
  if(!value||!/^\d{5}$/.test(value))return;
  const pair=(postalAreas as Record<string,number[]>)[value];
  return pair?{lat:pair[0],lng:pair[1]}:undefined;
}

export function startingPlace(saved:unknown,range:unknown,headers:Pick<Headers,"get">):Place{
  const chosen=findCity(saved);
  const radius=(!chosen&&saved!=null)?"10":(ranges.find(r=>r===range)??"10");
  if(chosen)return {city:chosen,range:radius,source:"saved"};
  const fallback:Place={city:findCity("frisco")!,range:radius,source:"default"};
  if(headers.get("x-vercel-ip-country")!=="US"||headers.get("x-vercel-ip-country-region")!=="TX")return fallback;

  const name=(headers.get("x-vercel-ip-city")??"").replace(/%20|\+/gi," ").trim().toLowerCase();
  const named=cities.find(c=>c.name.toLowerCase()===name);
  const zip=postalPoint(headers.get("x-vercel-ip-postal-code"));
  const network=networkPoint(headers);
  const city=named??(zip&&closest(zip))??(network&&closest(network));
  if(!city)return fallback;
  const coarse:Place={city,range:radius,source:"estimate"};

  // These are related IP hints, not independent measurements. Discard
  // inconsistent points rather than shifting the pickup radius to another city.
  const nearCity=(p:Point)=>closest(p)?.metro===city.metro&&miles(city,p)<=10;
  if((zip&&!nearCity(zip))||(network&&!nearCity(network)))return coarse;
  if(zip&&network&&miles(zip,network)>5)return coarse;

  // A postal point can stand alone. Network coordinates need a matching
  // city or postal area. Never serialize raw headers into the client.
  const origin=network&&(zip||named)?network:zip;
  if(!origin)return coarse;
  const point={lat:Number(origin.lat.toFixed(2)),lng:Number(origin.lng.toFixed(2))};
  return {...coarse,point};
}
