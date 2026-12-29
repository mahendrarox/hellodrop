import {findCity} from "../feed/locations";

// The area prefix selects a supported preview route. The card and order
// always use the approved pickup city, even outside the preview markets.
export function privatePath(city:string,id:string,revision:number){
  const prefix=city.trim().toLowerCase().replaceAll(" ","-");
  const area=findCity(prefix)?prefix:"prosper";
  const slug="drop-"+id+"-"+revision;
  return {area,slug,path:"/"+area+"/studio/"+slug};
}
