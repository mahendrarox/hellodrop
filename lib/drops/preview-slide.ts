import type {RestaurantSlide,Allergen,DropRun} from "../feed/model";
import {instant,localTime,closeTime,priceFor} from "./setup";
import type {Saved} from "./studio-db";

// Map a complete saved revision to feed fields. No customer endpoint, approvals,
// contact data, attribution or internal terms are copied into this read model.
export function previewSlide({id,draft:d,revision}:Saved):RestaurantSlide {
  const time_zone="America/Chicago";
  const close=closeTime(d)!;
  const price=priceFor(d,1)!;
  const media=(key:string)=>"/api/studio-drafts?media="+key;
  const base={created_at:"",updated_at:"",id,slug:id};
  const restaurant={...base,name:d.restaurant,address:d.address,status:"draft" as const,
    area_id:id,cuisine_id:id,lat:d.restaurantPin?.lat??null,lng:d.restaurantPin?.lng??null,contact_phone:null,payout_account_ref:null,terms_accepted_at:null};
  const drop={...base,restaurant_id:id,dish_key:id,status:"draft" as const,redirect_drop_id:null};
  const run:DropRun={
    ...(d.story?.trim()?{story:d.story}:{}),
    packFeeds:Number(d.feeds),taxAdded:d.mode==="added"&&price.tax>0,
    ...(d.occasion?.trim()?{occasion:d.occasion.trim()}:{}),
    ...base,drop_id:id,run_number:revision,name:d.name,short_name:null,
    description:"One "+d.unit+" serves "+d.feeds+".",
    includes:d.contents.split(/\n+/).map(line=>line.trim()).filter(Boolean),
    allergens:d.contains.map(a=>a==="None declared"?a:a.toLowerCase() as Allergen),
    price_cents:+d.price*100,quantity:+d.stock,paid_units:0,held_units:0,
    max_units_per_phone:Number(d.limit) as DropRun["max_units_per_phone"],format:d.format??"pickup",
    opens_at:new Date(localTime(d.opens)!).toISOString(),closes_at:new Date(close).toISOString(),
    use_starts_at:new Date(instant(d.date,d.start)!).toISOString(),
    use_ends_at:new Date(instant(d.date,d.end)!).toISOString(),use_window_text:"",
    prep_lead_minutes:+d.prep,video_url:d.video?media(d.video):null,poster_url:media(d.poster),
    cancelled_at:null,first_sold_out_at:null,final_count_sent_at:null,approved_at:null,approved_by:null,
    studioPreview:{
      summary:"Serves "+d.feeds+" per "+d.unit+(!price.tax?"":d.mode==="added"?" · Plus tax":" · Tax included"),
      price:"$"+(price.total/100).toFixed(2)+(price.tax?" total including tax":" total"),
      cutoff:new Date(close).toLocaleString("en-US",{timeZone:time_zone,weekday:"short",month:"short",day:"numeric",hour:"numeric",minute:"2-digit",timeZoneName:"short"})
    }
  };
  return {restaurant,area:{...base,name:d.city,time_zone,is_default:false},cuisine:{...base,label:""},drops:[{drop,run}]};
}
