import {fixtureTables} from "../../lib/feed/fixtures";
import type {MarketCard} from "../../lib/feed/market-packs";
import biryani from "../../public/feed-preview/biryani.webp";
import thali from "../../public/feed-preview/thali.webp";
import pizza from "../../public/feed-preview/pizza.webp";
import taco from "../../public/feed-preview/taco.webp";
import paneer from "../../public/feed-preview/paneer-pulav.webp";
import goat from "../../public/feed-preview/goat-biryani.webp";

// Only the signed staging page calls this factory. No offer, seller or
// availability data is read from a real publication.
export function sampleCards(now:number):MarketCard[]{
  return ["Biryani Tray","Thali","Family Pizza","Taco Box","Paneer Pulav","Goat Biryani"].map((name,i)=>{
    const seller=["Saffron Table","Saffron Table","Oak Pizza","Casa Taco","Green Leaf","Spice Lane"][i];
    const id="sample-"+i,restaurantId="sample-location-"+(i||1);
    return {
      area:fixtureTables.areas[0],
      restaurant:{...fixtureTables.restaurants[0],id:restaurantId,name:seller,address:"Sample address "+restaurantId},
      cuisine:fixtureTables.cuisines[i===2?2:i===3?0:1],
      drops:[{drop:{...fixtureTables.drops[0],id,restaurant_id:restaurantId,slug:id},
        run:{...fixtureTables.drop_runs[0],id,drop_id:id,name,short_name:i===0?"Biryani":null,
          poster_url:[biryani,thali,pizza,taco,paneer,goat][i].src,video_url:null,
          price_cents:[35,24,24,22,28,39][i]*100,closes_at:new Date(now+[11,13,14,24,25,48][i]*3600000).toISOString(),
          use_starts_at:new Date(now+72*3600000).toISOString()}}]
    };
  });
}
