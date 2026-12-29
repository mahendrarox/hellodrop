import { marketTables,nearbyView,marketSlides } from "./markets";
import type {SlideDrop} from "./model";
import type { Place } from "./locations";
import { foodPreviewRun } from "./preview-food";
import { anonymous, type FaceCustomer } from "./face";
import {previewRoute,type RouteResult,type View} from "./navigation";
import { bestDrop,readFeed, type Area, type Cuisine, type Restaurant, type Drop, type DropRun, type FeedTables, type FeedReadSource } from "./model";

/** Synthetic approved fixture rows, not real offers. No phone, account, order,
 * customer identifier, or database mutation. Fixed clock for visual comparison. */
export const FIXTURE_NOW=Date.parse("2026-12-16T16:00:00Z");
const stamped="2026-12-15T12:00:00Z";
const base=(id:string)=>({id,created_at:stamped,updated_at:stamped});
const areas:Area[]=[
  {...base("area-frisco"),slug:"frisco",name:"Frisco",time_zone:"America/Chicago",is_default:true},
  {...base("area-prosper"),slug:"prosper",name:"Prosper",time_zone:"America/Chicago",is_default:false},
];
const cuisines:Cuisine[]=["Tacos","Indian","Pizza","Dim sum"].map(label=>({...base(label.toLowerCase().replace(" ","-")),slug:label.toLowerCase().replace(" ","-"),label}));
function restaurant(id:string,name:string,area:string,cuisine:string):Restaurant {
  return {...base(id),area_id:"area-"+area,cuisine_id:cuisine,slug:id,name,address:"Fixture only",lat:null,lng:null,status:"active",contact_phone:null,payout_account_ref:null,terms_accepted_at:stamped};
}
const restaurants=[restaurant("casa-lumbre","Casa Lumbre","frisco","tacos"),restaurant("saffron-table","Saffron Table","prosper","indian"),restaurant("brick-ember","Brick & Ember","prosper","pizza"),restaurant("jade-lantern","Jade Lantern","frisco","dim-sum")];
const drops:Drop[]=[
  ["taco","casa-lumbre","Taco Family Box"],["thali","saffron-table","Thali for Two"],["biryani","saffron-table","Biryani Family Tray"],["pizza","brick-ember","Two Pies + Knots"],["dim-sum","jade-lantern","Dim Sum Night"],
].map(([id,restaurant_id,dish_key])=>({...base(id),restaurant_id,slug:id,dish_key,status:"active",redirect_drop_id:null}));
const run=(drop_id:string,name:string,short_name:string|null,price_cents:number,quantity:number,paid_units:number,more:Partial<DropRun>={}):DropRun=>({
  ...base("run-"+drop_id),drop_id,run_number:1,name,short_name,description:"Sample meal for the fixture preview.",includes:["Sample meal, one order"],allergens:["None declared"],price_cents,quantity,paid_units,held_units:0,max_units_per_phone:4,format:"pickup",
  opens_at:"2026-12-16T12:00:00Z",closes_at:"2026-12-17T19:00:00Z",use_starts_at:"2026-12-17T23:00:00Z",use_ends_at:"2026-12-18T02:00:00Z",use_window_text:"Thu, 5–8 PM",prep_lead_minutes:60,video_url:null,poster_url:"/p1a-fixtures/"+drop_id+".webp",cancelled_at:null,first_sold_out_at:null,final_count_sent_at:null,approved_at:stamped,approved_by:"fixture-approval",...more
});
const drop_runs:DropRun[]=[
  run("taco","Taco Family Box",null,2500,25,7,{description:"Twelve tacos, rice, beans, chips and salsa. Dinner for four to six.",includes:["12 tacos","Rice, 16 oz","Beans, 16 oz","Chips and salsa"],allergens:["wheat","milk"]}),
  run("thali","Thali for Two","Thali",2400,20,14,{description:"A thali for two with curries, rice, bread and dessert.",includes:["2 curries","Dal","Rice","Naan","Dessert"],allergens:["milk","wheat"],closes_at:"2027-01-03T20:00:00Z",use_starts_at:"2027-01-04T23:00:00Z",use_ends_at:"2027-01-15T02:00:00Z",use_window_text:"Jan 4–14"}),
  run("biryani","Biryani Family Tray","Biryani",3200,25,16,{closes_at:"2026-12-18T19:00:00Z",use_starts_at:"2026-12-18T23:00:00Z",use_ends_at:"2026-12-19T02:00:00Z",use_window_text:"Fri, 5–8 PM"}),
  run("pizza","Two Pies + Knots",null,2200,20,0,{opens_at:"2026-12-18T16:00:00Z",closes_at:"2026-12-19T20:00:00Z",use_starts_at:"2026-12-19T22:00:00Z",use_ends_at:"2026-12-20T01:00:00Z",use_window_text:"Sat, 4–7 PM"}),
  run("dim-sum","Dim Sum Night",null,2800,20,20,{opens_at:"2026-12-15T16:00:00Z",first_sold_out_at:"2026-12-15T19:00:00Z",closes_at:"2026-12-16T19:00:00Z",use_starts_at:"2026-12-16T23:00:00Z",use_ends_at:"2026-12-17T02:00:00Z"}),
];
// Illustrative Prosper offers for the staging discovery feed. Keep the
// single-cuisine pilot fixtures independent for regression comparisons.
const moreIndian = [
  {id:"the-dum-house", name:"The Dum House", dish:"goat-biryani", title:"Goat Dum Biryani",
    price:2900, left:7, close:"2026-12-18T20:00:00Z", start:"2026-12-19T00:00:00Z", end:"2026-12-19T02:00:00Z", window:"Fri, 6–8 PM"},
  {id:"curry-leaf", name:"Curry Leaf", dish:"paneer-pulav", title:"Paneer Pulav",
    price:2200, left:12, close:"2026-12-19T16:00:00Z", start:"2026-12-19T18:00:00Z", end:"2026-12-19T20:00:00Z", window:"Sat, 12–2 PM"},
  {id:"spice-yard", name:"Spice Yard", dish:"egg-biryani", title:"Egg Biryani",
    price:1800, left:5, close:"2026-12-19T20:00:00Z", start:"2026-12-19T23:00:00Z", end:"2026-12-20T01:00:00Z", window:"Sat, 5–7 PM"},
];
const discoveryTables:FeedTables={
  areas,cuisines,
  restaurants:[...restaurants,...moreIndian.map(r=>restaurant(r.id,r.name,"prosper","indian"))],
  drops:[...drops,...moreIndian.map((r):Drop=>({...base(r.dish),restaurant_id:r.id,slug:r.dish,dish_key:r.title,status:"active",redirect_drop_id:null}))],
  drop_runs:[...drop_runs,...moreIndian.map(r=>run(r.dish,r.title,null,r.price,20,20-r.left,{
    closes_at:r.close,use_starts_at:r.start,use_ends_at:r.end,use_window_text:r.window,
  }))].map(foodPreviewRun),
};
export const fixtureTables:FeedTables={areas,cuisines,restaurants,drops,drop_runs};
export const fixtureSource:FeedReadSource={read:now=>readFeed(fixtureTables,now)};
export const fixtureKeys=["taco","thali","biryani","scheduled","sold-out","closed","held","paused","single","area-frisco","area-prosper","motion","motion-fail","motion-paused","motion-sold","motion-closed","empty","menu-long"] as const;
export type FixtureKey=typeof fixtureKeys[number];
export function fixtureKey(value:unknown):FixtureKey|undefined {return fixtureKeys.find(k=>k===value);}
export function fixtureView(key:FixtureKey, now=FIXTURE_NOW,visitIds?:readonly string[]):View {
  const selectedDrop=key==="motion-sold"?"dim-sum":key.startsWith("motion")||key==="menu-long"?"taco":key==="empty"?"":key==="area-frisco"?"taco":key==="area-prosper"?"thali":key==="scheduled"?"pizza":key==="sold-out"?"dim-sum":key==="closed"||key==="held"||key==="paused"||key==="single"?"taco":key;
  let tables=fixtureTables;
  if(key==="empty")tables={...tables,restaurants:[]};
  if(key==="single")tables={...tables,restaurants:[restaurants[0]]};
  if(key==="area-frisco"||key==="area-prosper")tables={...tables,restaurants:restaurants.filter(r=>r.area_id===key)};
  if(key==="closed"||key==="held"||key==="motion-closed")tables={...tables,drop_runs:tables.drop_runs.map(r=>r.drop_id!=="taco"?r:key==="closed"||key==="motion-closed"?{...r,closes_at:"2026-12-16T15:00:00Z"}:{...r,held_units:18})};
  if(key==="motion")tables=discoveryTables;
  else if(key.startsWith("motion"))tables={...tables,drop_runs:tables.drop_runs.map(r=>({...r,video_url:key==="motion-fail"&&r.drop_id==="taco"?"/p1a-fixtures/missing-motion.webm":"/p1a-fixtures/"+(["taco","thali","biryani"].includes(r.drop_id)?r.drop_id:"taco")+"-motion.webm"}))};
  if(key==="menu-long"){
    const extra=["Mediterranean","Seafood","Korean","Barbecue","Sandwiches"].map((label,i)=>{
      const id="extra-"+i;
      return {cuisine:{...base(id),slug:id,label},restaurant:restaurant(id,"Fixture "+label,"frisco",id),
        drop:{...drops[0],id,slug:id,restaurant_id:id},run:run(id,"Sample Meal",null,2500,25,0,{poster_url:"/p1a-fixtures/taco.webp"})};
    });
    tables={...tables,cuisines:[...tables.cuisines,...extra.map(x=>x.cuisine)],restaurants:[...tables.restaurants,...extra.map(x=>x.restaurant)],drops:[...tables.drops,...extra.map(x=>x.drop)],drop_runs:[...tables.drop_runs,...extra.map(x=>x.run)]};
  }
  const snapshot=readFeed(tables,now,{visitIds,limit:key==="motion"?Infinity:undefined});
  const index=snapshot.slides.findIndex(s=>s.drops.some(d=>d.drop.id===selectedDrop));
  return {snapshot,index,selectedDrop,paused:key==="paused"||key==="motion-paused",area:snapshot.slides[index]?.area??areas[0]};
}
/** Every state-table row reachable as pure fixtures. None is a live customer
 * or settings override accepted by the HTTP route. */
export function scenario(row:number):{key:FixtureKey; customer:FaceCustomer} {
  const customer={...anonymous};
  if(row===3){customer.unitsClaimed=4;customer.hasUnusedPass=true;}
  if(row===4||row===9)customer.hasUnusedPass=true;
  if(row===6)customer.reminder="confirmed";
  if(row===7)customer.reminder="pending";
  if(row===10)customer.follow="confirmed";
  if(row===11)customer.follow="pending";
  return {key:row===4||row===5?"held":row>=6&&row<=8?"scheduled":row>=9?"sold-out":"taco",customer};
}

/** Extra synthetic links exercise retired/no-approved-run fallback without
 * altering the visible fixture feed. No real restaurant data. */
const markets=marketTables(discoveryTables);
export const browseSlides=(now:number)=>marketSlides(markets,now);
const routeTables:FeedTables={...markets,drops:[...markets.drops,
  {...drops[0],id:"retired-taco",slug:"retired-taco",status:"retired",redirect_drop_id:"taco"},
  {...drops[0],id:"cancelled-taco",slug:"cancelled-taco",status:"active"},
  {...drops[0],id:"no-run-taco",slug:"no-run-taco",status:"active"},
],drop_runs:[...markets.drop_runs,{...drop_runs[0],id:"cancelled-run",drop_id:"cancelled-taco",cancelled_at:stamped}]};
export type PreviewRequest={linked?:SlideDrop&{studioSeller?:Omit<import("./model").RestaurantSlide,"drops">}}&({kind:"nearby";place:Place}|{kind:"fixture";key:FixtureKey}|{kind:"route";area:string;restaurant?:string;drop?:string});
export function readPreview(request:PreviewRequest,now=FIXTURE_NOW,visitIds?:readonly string[]):RouteResult{
  if(request.kind==="fixture")return {kind:"view",view:fixtureView(request.key,now,visitIds)};
  const seller=request.linked?.studioSeller;
  if(seller&&request.linked&&request.kind==="route"&&request.restaurant==="studio"&&
     request.area===seller.area.slug&&request.drop===request.linked.drop.slug){
    return {kind:"view",view:{snapshot:{now,slides:[{...seller,drops:[request.linked]}]},index:0,
      selectedDrop:request.linked.drop.id,paused:false,area:seller.area}};
  }
  if(seller&&request.linked&&request.kind==="route"&&!request.restaurant&&request.area===seller.area.slug){
    const result=previewRoute(routeTables,now,request.area,undefined,undefined,visitIds);
    if(result.kind==="view"){
      const {view}=result;
      const slides=[{...seller,drops:[request.linked]},...view.snapshot.slides];
      return {kind:"view",view:{...view,snapshot:{now,slides},selectedDrop:request.linked.drop.id,index:0}};
    }
  }
  if(seller)request={...request,linked:undefined};
  const direct=request.kind==="route"&&request.restaurant==="saffron-table"&&request.drop==="biryani-test-tray"&&request.area==="prosper";
  const result:RouteResult=request.kind==="nearby"?{kind:"view",view:nearbyView(markets,request.place,now,visitIds)}:
    previewRoute(routeTables,now,request.area,request.restaurant,direct&&request.linked?"biryani":request.drop,visitIds);
  if(!request.linked||result.kind!=="view")return result;
  const view=result.view;
  const linked=request.linked;
  const slides=view.snapshot.slides.map(slide=>slide.restaurant.id==="saffron-table"?
    {...slide,drops:[linked,...slide.drops]}:slide);
  const select=direct||(slides[view.index]?.restaurant.id==="saffron-table"&&(request.kind==="nearby"||!request.drop));
  return {kind:"view",view:{...view,snapshot:{...view.snapshot,slides},selectedDrop:select?linked.drop.id:view.selectedDrop}};
}
