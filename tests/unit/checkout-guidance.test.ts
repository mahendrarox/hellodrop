import test from "node:test";
import assert from "node:assert/strict";
import {storyInput,vagueContents} from "../../lib/drops/story";
import {mobileInput} from "../../lib/drops/mobile-input";
import {pickupSlotText} from "../../lib/feed/face";
import {pickupDirectorySlot} from "../../lib/pilot/pickup-directory";

test("[#573 RD-04] D-14 T-104 Story paste and unnamed contents",()=>{
  assert.equal(storyInput("🌶\u0000\ud800"),"🌶");
  for(const item of ["Chef's Special appetizer","2 desserts","Dessert (4 pieces)","Rice, - Dessert"])
    assert.ok(vagueContents(item));
  assert.equal(vagueContents("Rice, 2 mango puddings"),false);
});
test("[#573 RD-03] D-13 T-104 near pickup includes calendar day and CT",()=>{
  assert.equal(pickupSlotText(Date.parse("2027-01-04T23:00Z"),Date.parse("2027-01-05T01:00Z"),"America/Chicago"),"Mon, Jan 4, 5–7 PM CT");
  assert.equal(pickupDirectorySlot({date:"2027-01-04",start:"17:00",end:"19:00"}),"Mon, Jan 4, 5–7 PM CT");
});
test("[#576 RD-02] T-104 only complete rehearsal numbers pass the mobile hint",()=>{
  assert.equal(mobileInput("214555").hint,"4 more digits needed");
  assert.equal(mobileInput("+1 (214) 5").hint,"6 more digits needed");
  assert.equal(mobileInput("1214555").hint,"4 more digits needed");
  assert.equal(mobileInput("+1 214-555-012").complete,false);
  assert.equal(mobileInput("+1 (214) 555-0123").value,"214-555-0123");
  assert.equal(mobileInput("2145550123",false).complete,false);
  assert.equal(mobileInput("9725550100").complete,true);
  assert.equal(mobileInput("9725550200").hint,"Check this number");
});
