import {cities,findCity,miles} from "../feed/locations";
// Only display a named, consistent hint. Do not serialize coordinates or store the guess.
export function distantCity(h:Pick<Headers,"get">,areas:string[],answered:boolean) {
  if(answered||!areas.length||h.get("x-vercel-ip-country")!=="US"||h.get("x-vercel-ip-country-region")!=="TX")return;
  const name=h.get("x-vercel-ip-city")?.replace(/%20|\+/g," ").toLowerCase();
  const city=cities.find(c=>c.name.toLowerCase()===name);
  if(!city)return;
  const lat=h.get("x-vercel-ip-latitude"),lng=h.get("x-vercel-ip-longitude");
  if(lat||lng){
    if(!lat||!lng||!Number.isFinite(+lat)||!Number.isFinite(+lng)||miles(city,{lat:+lat,lng:+lng})>30)return;
  }
  if(areas.every(slug=>{const area=findCity(slug);return !!area&&city.metro!==area.metro;}))return city.name;
}
