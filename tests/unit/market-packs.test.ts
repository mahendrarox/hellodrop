import {test} from "node:test";
import assert from "node:assert/strict";
import {groupMarketPacks,packHref,packLabels} from "../../lib/feed/market-packs";
import type {RestaurantSlide} from "../../lib/feed/model";

const now=Date.parse("2027-01-17T00:00:00Z");
function offer(id:string,cents:number,state="open",address="1 Test",date="2027-01-17T02:00:00Z"){
  return {restaurant:{name:"Test Kitchen",address,id},area:{slug:"frisco",name:"Frisco",time_zone:"America/Chicago"},
    cuisine:{label:"Indian"},drops:[{drop:{id,slug:"drop-"+id},run:{id,name:"Pack "+id,short_name:id,price_cents:cents,
      opens_at:state==="future"?"2027-01-17T00:30:00Z":"2027-01-16T22:00:00Z",use_starts_at:date,closes_at:state==="closed"?"2027-01-16T23:00:00Z":"2027-01-17T01:00:00Z",initialAvailability:state}}]} as unknown as RestaurantSlide;
}
test("[#536 RD-01] D-23 D-48 D-50 D-51 group by exact counter and Central date, price order, closed siblings and explicit links",()=>{
  for(let n=1;n<=4;n++){
    const rows=Array.from({length:n},(_,i)=>offer(String(i),3000-i*100));
    const grouped=groupMarketPacks(rows,now);
    assert.equal(grouped.length,1);
    assert.deepEqual(grouped[0].drops.map(d=>d.run.id),rows.map((_,i)=>String(n-1-i)));
  }
  const open=offer("open",4000),sold=offer("sold",2000,"sold_out"),closed=offer("closed",3000,"closed");
  const other=offer("other",1000,"open","2 Test"),tomorrow=offer("tomorrow",1000,"open","1 Test","2027-01-18T02:00:00Z");
  const grouped=groupMarketPacks([open,sold,closed,other,tomorrow],now);
  assert.equal(grouped.length,3);
  assert.deepEqual(grouped[0].drops.map(d=>d.run.id),["sold","closed","open"]);
  assert.equal(grouped[0].selectedRun,"open");
  assert.equal(groupMarketPacks([open,sold,closed],now,"drop-closed")[0].selectedRun,"closed");
  assert.equal(groupMarketPacks([open,sold],now,"drop-missing").length,0);
  assert.equal(groupMarketPacks([sold],now).length,0);
  const future=offer("future",1000,"future"),held=offer("held",1500,"held");
  assert.equal(groupMarketPacks([future,held,open],now)[0].selectedRun,"open");
  assert.equal(groupMarketPacks([future,open],now,"drop-future")[0].selectedRun,"future");
  assert.deepEqual(packLabels([open.drops[0]]),["open"]);
  assert.equal(groupMarketPacks([future],now).length,0);
  assert.equal(groupMarketPacks([future,offer("future2",1200,"future")],now).length,0);
  const variant=offer("variant",5000);variant.restaurant.name=" test   KITCHEN ";variant.restaurant.address=" 1  TEST ";
  assert.equal(groupMarketPacks([open,variant],now)[0].drops.length,2);
  const named=["Silver","Gold","Thali"].map((name,i)=>{
    const row=offer(name,2000+i*1000).drops[0];
    row.run.name="Sankranti Party Pack "+name;row.run.short_name=null;
    return row;
  });
  assert.deepEqual(packLabels(named),["Silver","Gold","Thali"]);
  named[1].run.name=named[0].run.name;
  assert.deepEqual(packLabels(named),["$20","$30","Thali"]);
});
test("[#536 RD-02] Keep raw source provenance on direct pack navigation",()=>{
  assert.equal(packHref("frisco","drop-open","a".repeat(64)),"/frisco/studio/drop-open?hdsrc="+"a".repeat(64));
  assert.equal(packHref("frisco","drop-open","bad"),"/frisco/studio/drop-open");
});

test("[#549 RD-01] Scheduled discovery places open groups first, then next opening; legacy remains hidden",()=>{
  const live=offer("live",4000,"open","1 Test");
  const soon=offer("soon",3000,"future","2 Test"),later=offer("later",2000,"future","3 Test");
  later.drops[0].run.opens_at="2027-01-17T00:45:00Z";
  const sibling=offer("sibling",2000,"future","2 Test");
  sibling.drops[0].run.opens_at="2027-01-17T00:40:00Z";
  const stopped=offer("stopped",1000,"future","4 Test");
  Object.assign(stopped.drops[0].run,{initialAvailability:"stopped"});
  assert.deepEqual(groupMarketPacks([later,soon,sibling,stopped,live],now).map(c=>c.selectedRun),["live"]);
  assert.deepEqual(groupMarketPacks([later,soon,sibling,stopped,live],now,undefined,true).map(c=>c.selectedRun),["live","soon","later"]);
  assert.deepEqual(groupMarketPacks([soon,sibling],now,undefined,true)[0].drops.map(d=>d.run.id),["sibling","soon"]);
  assert.equal(groupMarketPacks([soon,sibling],now,"drop-sibling",true)[0].selectedRun,"sibling");
  const at=Date.parse(soon.drops[0].run.opens_at);
  assert.equal(groupMarketPacks([soon],at-60000,undefined,true)[0].selectedRun,"soon");
  assert.equal(groupMarketPacks([soon],at,undefined,true)[0].selectedRun,"soon");
  assert.equal(groupMarketPacks([soon],at+60000,undefined,true)[0].selectedRun,"soon");
});
