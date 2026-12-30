import test from "node:test";
import assert from "node:assert/strict";
import {withDate,previewAvailability} from "../../lib/feed/near-date";
import {empty,issues} from "../../lib/drops/setup";

const zone="America/Chicago",at=Date.parse("2027-01-15T00:30:00Z"),day=86400000;
test("[#513 RD-02] D-1 T-5 A Drop more than six days away says the date, a near one keeps the weekday",()=>{
  assert.equal(withDate("Thu, 6:30–7:15 PM",at,at-14*day,zone),"Thu, Jan 14, 6:30–7:15 PM");
  assert.equal(withDate("Thu 6 PM",at,at-7*day,zone),"Thu, Jan 14, 6 PM");
  for(const text of ["Thu, 6:30–7:15 PM","Today, 6 PM"])assert.equal(withDate(text,at,at-2*day,zone),text);
  assert.equal(withDate("Back soon",at,at-14*day,zone),"Back soon");
  assert.equal(withDate("Thu, Jan 14, 6 PM",at,at-14*day,zone),"Thu, Jan 14, 6 PM");
  assert.equal(withDate("—",NaN,at,zone),"—");
});
test("[#513 RD-03] S-3 The schedule warning names the box that is empty",()=>{
  const d={...empty,address:"123 Sample Way",city:"Prosper",date:"2099-07-04",start:"18:00",end:"20:00",prep:"60",opens:"2020-01-01T09:00",phone:"2145550100"};
  const warning=(change:object)=>issues({...d,...change},Date.now())[2];
  assert.match(warning({prep:""}),/^Enter the prep time/);
  assert.match(warning({date:""}),/^Choose a pickup date/);
  assert.match(warning({end:""}),/^Choose when pickup starts/);
  assert.match(warning({prep:"9999"}),/^Use valid Central times/);
  assert.equal(warning({}),"");
});

test("[#513 RD-02] D-45 T-5 Studio uses the actual deadline even when a future opening is days away",()=>{
  const now=at-14*day,opens=at-day;
  const preview=previewAvailability(at,now,20,0);
  assert.equal(preview.stock,"20 left");
  assert.equal(preview.reading?.ms,14*day);
  // At the future opening, only then is the actual deadline under 48h.
  assert.equal(previewAvailability(at,opens,20,0).reading?.ms,day);
  assert.equal(previewAvailability(at,at-48*3600000,20,0).reading?.ms,48*3600000);
  assert.deepEqual(previewAvailability(at,at,20,0),{stock:"Closed",left:20,closed:true,reading:null});
  assert.deepEqual(previewAvailability(at,now,20,20),{stock:"Sold out",left:0,closed:false,reading:null});
  assert.equal(previewAvailability(at,now,20,25).reading,null);
});
