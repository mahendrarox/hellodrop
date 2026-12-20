import { cities,nearby,type Place } from "./locations";
import { readFeed,bestDrop,type FeedTables,type Area } from "./model";
import type { View } from "./navigation";

// Staging-only pickup pins and fictional restaurant samples. Each sample
// has separate restaurant, Drop and run IDs even when reusing dish footage.
const pins:Record<string,[number,number]>={
  "casa-lumbre":[33.156,-96.821],"jade-lantern":[33.136,-96.807],
  "saffron-table":[33.231,-96.807],"the-dum-house":[33.245,-96.795],
  "curry-leaf":[33.217,-96.819],"spice-yard":[33.237,-96.758],"brick-ember":[33.243,-96.832],
};
const samples=[
  ["dallas","Oak & Olive","pizza"],["fort-worth","West Fork Tacos","taco"],
  ["plano","Copper Pot","paneer-pulav"],["mckinney","Market Street Oven","pizza"],
  ["austin","Juniper Kitchen","goat-biryani"],["austin","Sunset Masa","taco"],
  ["round-rock","Red Rock Oven","pizza"],["houston","Bayou Table","paneer-pulav"],
  ["katy","Prairie Hearth","pizza"],["sugar-land","Lime & Masa","taco"],
  ["san-antonio","River Bend Tacos","taco"],["new-braunfels","Hill Country Oven","pizza"],
];
export function marketTables(base:FeedTables):FeedTables {
  const areas:Area[]=cities.map(c=>({...base.areas[0],id:"area-"+c.slug,slug:c.slug,name:c.name,is_default:c.slug==="frisco"}));
  const restaurants=base.restaurants.map(r=>({...r,lat:pins[r.id][0],lng:pins[r.id][1]}));
  const drops=[...base.drops],drop_runs=[...base.drop_runs];
  for(const [area,name,dish] of samples){
    const center=cities.find(c=>c.slug===area)!;
    const id=name.toLowerCase().replace(" & "," ").replaceAll(" ","-");
    const drop=base.drops.find(d=>d.id===dish)!;
    const original=base.restaurants.find(r=>r.id===drop.restaurant_id)!;
    const run=base.drop_runs.find(r=>r.drop_id===dish)!;
    restaurants.push({...original,id,name,slug:id,area_id:"area-"+area,lat:center.lat+(dish==="taco" ? 0.018 : -0.009),lng:center.lng+.006});
    const dropId=id+"-"+dish;
    drops.push({...drop,id:dropId,restaurant_id:id});
    drop_runs.push({...run,id:"run-"+dropId,drop_id:dropId});
  }
  return {areas,cuisines:base.cuisines,restaurants,drops,drop_runs};
}
export function marketSlides(tables:FeedTables,now:number,visitIds?:readonly string[]){
  return readFeed(tables,now,{limit:Infinity,visitIds}).slides;
}
export function nearbyView(tables:FeedTables,place:Place,now:number,visitIds?:readonly string[]):View{
  const slides=nearby(marketSlides(tables,now,visitIds),place);
  const area=tables.areas.find(a=>a.slug===place.city.slug)!;
  return {area,snapshot:{slides,now},index:slides.length?0:-1,selectedDrop:slides.length?bestDrop(slides[0],now).drop.id:"",paused:false};
}
