import { fixtureTables, FIXTURE_NOW } from "./fixtures";
import { readFeed, type DropRun, type FeedTables } from "./model";
import { choicesFrom, type DishInfo } from "./dish-selection";

// Synthetic, staging-only. Never submitted for activation. No customer data.
type Sample = [string,string,string,string,string,string,string,string,number,number,number,number,number,number,string,DropRun["allergens"]];
const samples: Sample[] = [
  ["chicken-biryani","Biryani","Chicken","Saffron Table","Prosper","Chicken Biryani","Family tray + raita","4",32,9,18,17,20,2,"Saffron rice layered with slow-cooked chicken, mint and caramelized onions.",["milk"]],
  ["goat-biryani","Biryani","Goat","The Dum House","Frisco","Goat Dum Biryani","Goat + mirchi ka salan","3",29,7,17,18,20,3,"Slow-cooked goat and basmati rice with onion, chili gravy and yogurt.",["milk","peanut"]],
  ["paneer-biryani","Biryani","Paneer","Curry Leaf","Prosper","Paneer Biryani","Paneer tikka + raita","2",22,12,18,16,19,4,"Charred paneer, peas, aromatic rice and mint with raita.",["milk"]],
  ["egg-biryani","Biryani","Egg","Spice Yard","McKinney","Egg Biryani","Spiced eggs + rice","2",18,5,19,17,19,5,"Boiled eggs, saffron rice and fried onions with yogurt.",["egg","milk"]],
  ["chicken-pulav","Pulav","Chicken","Curry Leaf","Prosper","Chicken Pulav","Chicken + mint rice","3",26,11,18,18,20,6,"Chicken with short-grain rice, mint and green chilies. Served with raita.",["milk"]],
  ["vegetable-pulav","Pulav","Vegetable","Saffron Kitchen","Prosper","Vegetable Pulav","Veggies + cashews","2",17,6,17,17,19,7,"Basmati rice with peas, beans, carrots and toasted cashews in ghee.",["milk","tree nut"]],
  ["mutton-pulav","Pulav","Mutton","Pepper Grove","Frisco","Mutton Pulav","Mutton + pepper rice","4",34,8,19,17,21,8,"Black pepper mutton with spiced rice, fresh herbs, onions and yogurt.",["milk"]],
  ["taco-box","Tacos","Family box","Casa Lumbre","Frisco","Taco Family Box","12 tacos + sides","4–6",25,18,17,17,20,0,"Carne asada tacos with cilantro and lime, rice, beans, chips and salsa.",["wheat","milk"]],
  ["thali","Thali","For two","Saffron Table","Prosper","Thali for Two","2 curries + dal + naan","2",24,6,17,17,20,1,"Paneer curry, spinach curry, dal, basmati rice, naan, raita and gulab jamun.",["milk","wheat"]],
];
const slug = (name: string) => name.toLowerCase().replaceAll(" ","-");
const local = (day:number, hour:number) => new Date(Date.UTC(2026,11,day,hour+6)).toISOString();

export function dishFixtures() {
  const tables: FeedTables = {...fixtureTables,areas:[...fixtureTables.areas,
    {...fixtureTables.areas[0],id:"area-mckinney",slug:"mckinney",name:"McKinney",is_default:false}]};
  const catalog = new Map<string,DishInfo>();
  const restaurants = new Map<string,FeedTables["restaurants"][number]>();
  const drops: FeedTables["drops"][number][] = [];
  const drop_runs: DropRun[] = [];
  for (const [id,group,variant,name,city,title,contents,servings,price,left,day,start,end,media,description,allergens] of samples) {
    const restaurant = slug(name);
    restaurants.set(restaurant,{...tables.restaurants[0],id:restaurant,name,slug:restaurant,
      area_id:"area-"+slug(city), cuisine_id:group==="Tacos"?"tacos":"indian"});
    drops.push({...tables.drops[0],id,slug:id,restaurant_id:restaurant,dish_key:id});
    catalog.set(id,{group,variant,contents,servings,minimumServings:parseInt(servings,10)});
    drop_runs.push({...tables.drop_runs[0],id:"run-"+id,drop_id:id,name:title,description,
      includes:contents.split(" + "),allergens,price_cents:price*100,quantity:25,paid_units:25-left,
      closes_at:local(day,start-2),use_starts_at:local(day,start),use_ends_at:local(day,end),
      use_window_text:"Restaurant pickup",poster_url:"/dish-fixtures/"+media+".jpg",video_url:"/dish-fixtures/"+media+".mp4"});
  }
  const snapshot = readFeed({...tables,restaurants:[...restaurants.values()],drops,drop_runs}, FIXTURE_NOW);
  const choices = choicesFrom(snapshot,catalog);
  const order = [...catalog.keys()];
  // Pin the approved comparison order for sample data only.
  return choices.sort((a,b)=>order.indexOf(a.entry.drop.id)-order.indexOf(b.entry.drop.id));
}
