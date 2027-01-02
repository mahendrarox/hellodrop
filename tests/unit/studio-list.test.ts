import {test} from "node:test";
import assert from "node:assert/strict";
import {studioList,groupStatus,type StudioListRow} from "../../lib/drops/studio-list";
const row=(id:string,changes:Partial<StudioListRow>={}):StudioListRow=>({
  id,revision:1,name:"Biryani",restaurant:"Sample Kitchen",address:"100 Test Road",city:"Frisco",
  date:"2027-01-05",start:"18:00",end:"19:00",price:"32",stock:"20",remaining:null,status:"Draft",...changes
});
test("[#535 RD-05] R-1 S-3 T-73 group the working list by exact location, filter and order without mutation",()=>{
  const rows=[row("draft"),row("ended",{status:"Closed"}),row("approved",{status:"Approved"}),row("waiting",{status:"In review"}),
    row("late",{status:"Open",date:"2027-01-06",remaining:4}),row("early",{status:"Open",date:"2027-01-04",remaining:0}),
    row("branch",{address:"200 Test Road"}),row("unknown1",{address:""}),row("unknown2",{address:""}),
    row("case",{restaurant:" SAMPLE kitchen ",name:"Thali",status:"Approved",date:"2027-01-04"})];
  const before=JSON.stringify(rows);
  const groups=studioList(rows);
  assert.equal(groups.length,4);
  const kitchen=groups.find(g=>g.rows.length===7)!;
  assert.deepEqual(kitchen.rows.map(r=>r.id),["early","late","waiting","case","approved","draft","ended"]);
  assert.equal(kitchen.rows[0].remaining,0);
  assert.equal(studioList(rows,"thali")[0].rows[0].id,"case");
  assert.equal(studioList(rows,"SAMPLE kitchen").flatMap(g=>g.rows).length,10);
  assert.deepEqual(studioList(rows,"no match"),[]);
  assert.equal(JSON.stringify(rows),before);
});
test("[#535 RD-05] R-1 S-3 T-73 never invent an approval state or remaining stock",()=>{
  assert.equal(groupStatus("Scheduled"),"Live");
  assert.equal(groupStatus("All claimed"),"Live");
  assert.equal(groupStatus("Stopped"),"Ended");
  assert.equal(groupStatus("Expired"),"Ended");
  assert.equal(groupStatus("unknown"),"Status unavailable");
  assert.equal(studioList([row("unknown",{status:"unknown"})])[0].rows[0].remaining,null);
});
