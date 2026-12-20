import test from "node:test";
import assert from "node:assert/strict";
import { cuisineGroups,mainRestaurants } from "../../lib/feed/cuisines";
import { fixtureView } from "../../lib/feed/fixtures";

const slides=fixtureView("motion").snapshot.slides;
test("[#331 RD-01] F-1 F-2 T-93 restaurant count is independent of the number of dishes",()=>{
  const groups=cuisineGroups(slides);
  assert.equal(groups.length,4);
  const indian=groups.find(g=>g.cuisine.label==="Indian")!;
  assert.deepEqual(indian.restaurants.map(s=>s.restaurant.name),
    ["Saffron Table","The Dum House","Curry Leaf","Spice Yard"]);
  assert.equal(indian.restaurants.flatMap(s=>s.drops).length,5);
  assert.equal(mainRestaurants(slides),slides);
});

test("[#331 RD-01] F-3 F-6 T-94 All respects rank, variety, capacity and a pinned restaurant",()=>{
  const original=slides[0];
  const ranked=Array.from("AAAAABBBCCCDD",(id,i)=>({
    ...original,restaurant:{...original.restaurant,id:String(i)},cuisine:{...original.cuisine,id},
  }));
  const ids=(keep?:string)=>mainRestaurants(ranked,keep).map(s=>s.restaurant.id);
  assert.deepEqual(ids(),["0","1","5","6","8","9","11"]);
  assert.deepEqual(ids("4"),["0","4","5","6","8","9","11"]);
  assert.deepEqual(mainRestaurants(ranked.slice(0,8)),ranked.slice(0,7));
  assert.equal(cuisineGroups(ranked)[0].restaurants.length,5);
  assert.deepEqual(mainRestaurants([]),[]);
});
