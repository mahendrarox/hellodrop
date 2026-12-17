import test from "node:test";
import assert from "node:assert/strict";
import { previewSettings, stagingPreviewAllowed } from "../../lib/feed/preview";
import { dishFixtures } from "../../lib/feed/dish-fixtures";
import { selectDrop, selectedChoices, adjacent, countRestaurants, ordered } from "../../lib/feed/dish-selection";
const rows=dishFixtures();
const initial=selectDrop(rows);
const view=(state=initial)=>selectedChoices(rows,state,"rank");

test("[#317 RD-01] D-6 D-41 T-101 area filters all choices, remembers tabs, never leaks a previous city",()=>{
  assert.deepEqual(view().tabs,["Biryani","Pulav","Tacos","Thali"]);
  assert.equal(view().count,4);
  const prosperous=selectDrop(rows,initial,{area:"prosper"});
  assert.deepEqual(view(prosperous).strip.map(i=>i.label),["Chicken","Paneer"]);
  const paneer=selectDrop(rows,prosperous,{id:"paneer-biryani"});
  const pulav=selectDrop(rows,paneer,{group:"Pulav"});
  assert.equal(view(pulav).count,2);
  assert.equal(selectDrop(rows,pulav,{group:"Biryani"}).id,paneer.id);
  const frisco=selectDrop(rows,paneer,{area:"frisco"});
  assert.equal(view(frisco).count,1);
  assert.equal(frisco.id,"goat-biryani");
  assert.equal(selectDrop(rows,frisco,{id:"paneer-biryani"}).id,frisco.id);
  assert.equal(view(selectDrop(rows,frisco,{area:"empty"})).active,undefined);
});

test("[#317 RD-02] D-50 T-102 selection resolves one offer and unique media from current inventory",()=>{
  assert.equal(new Set(rows.map(r=>r.entry.run.video_url)).size,9);
  assert.equal(new Set(rows.map(r=>r.entry.run.poster_url)).size,9);
  const selected=selectDrop(rows,initial,{id:"goat-biryani"});
  const fresh=rows.filter(r=>r.entry.drop.id!==selected.id);
  const next=selectedChoices(fresh,selectDrop(fresh,selected),"rank").active!;
  assert.equal(next.entry.drop.id,"chicken-biryani");
  assert.equal(next.entry.run.price_cents,3200);
  assert.equal(next.slide.restaurant.name,"Saffron Table");
});

test("[#317 RD-02] D-49 T-103 comparison is stable, counts distinct restaurants and labels duplicate variants",()=>{
  const {options,active}=view();
  assert.equal(ordered(options,"price")[0].variant,"Egg");
  assert.equal(ordered(options,"pickup")[0].variant,"Goat");
  assert.equal(ordered(options,"servings")[0].variant,"Chicken");
  assert.equal(active,options[0]);
  const dup=[options[0],{...options[1],variant:"Chicken"},options[2]];
  assert.deepEqual(selectedChoices(dup,initial,"rank").strip.map(i=>i.label),["Saffron Table","The Dum House","Paneer"]);
  const same={...options[1],slide:options[0].slide};
  assert.equal(countRestaurants([options[0],same]),1);
  assert.equal(adjacent([options[0],same,options[2]],options[0],1),options[2]);
});

test("[#317 RD-01] D-51 T-105 display thresholds use eligible choices without increasing the pilot limit",()=>{
  for(const n of [1,2,4,5,10,11]){
    const sample=Array.from({length:n},(_,i)=>{
      const r=rows[i%4];
      return {...r,entry:{...r.entry,drop:{...r.entry.drop,id:String(i)}},slide:{...r.slide,restaurant:{...r.slide.restaurant,id:String(i)}}};
    });
    const chosen=selectDrop(sample,undefined,{id:String(n-1)});
    const result=selectedChoices(sample,chosen,"price");
    assert.equal(result.grouped,n>10);
    assert.equal(result.active?.entry.drop.id,String(n-1));
    assert.ok(result.strip.some(item=>item.row===result.active));
    assert.equal(result.strip.length,n>10?3:n);
  }
});

test("[#317 RD-04] S-3 T-70 staging fixtures cannot enable claims or signups",()=>{
  assert.equal(stagingPreviewAllowed({HELLODROP_ENV:"production"}),false);
  assert.equal(stagingPreviewAllowed({}),false);
  assert.equal(stagingPreviewAllowed({HELLODROP_ENV:"staging"}),true);
  const settings=previewSettings({LIVE_PAYMENTS:"on",DROPLIST_ENABLED:"on"});
  assert.equal(settings.livePayments,"off");
  assert.equal(settings.dropListEnabled,false);
});
