import {findCity} from "../feed/locations";

// The area prefix selects a supported preview route. The card and order
// always use the approved pickup city, even outside the preview markets.
export function privatePath(city:string,id:string,revision:number){
  const prefix=city.trim().toLowerCase().replaceAll(" ","-");
  const area=findCity(prefix)?prefix:"other-city";
  const slug="drop-"+id+"-"+revision;
  return {area,slug,path:"/"+area+"/studio/"+slug};
}

// Only old exact-version links used the Prosper prefix outside supported cities.
export function exactArea(requested:unknown,actual:string){
  return requested===actual||(requested==="prosper"&&actual==="other-city");
}

export function neutralExact(path:string){
  return /^\/other-city\/studio\/drop-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}-[1-9]\d{0,8}$/.test(path);
}
