import {test} from "node:test";
import assert from "node:assert/strict";
import {creatorListPage} from "../../lib/pilot/creator-list-page";

const path=(rev:number)=>"/frisco/studio/drop-12345678-1234-1234-1234-123456789abc-"+rev+"?hdsrc="+"a".repeat(64);
const row=(rev:number,name:string)=>({path:path(rev),name,opens:1,closes:100});
test("[#552 RD-03] L-5 L-11 K-11 T-73 private creator choice keeps exact signed destinations",()=>{
  const html=creatorListPage([row(1,'Tray <script>alert("x")</script> & rice'),row(2,"Family pack")])!;
  assert.ok(html.includes('href="'+path(1)+'"'));
  assert.ok(html.includes('href="'+path(2)+'"'));
  assert.ok(html.includes("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; rice"));
  assert.ok(!html.includes("<script"));
  assert.ok(!html.includes("<form"));
  assert.ok(html.includes("Private staging practice"));
  assert.ok(html.includes('href="/"'));
  assert.equal(creatorListPage([row(1,"Only one")]),undefined);
  for(const invalid of ["//outside.test", "javascript:alert(1)",path(2)+'" onclick="alert(1)',path(2).replace("hdsrc=","untrusted=")]){
    assert.equal(creatorListPage([row(1,"Tray"),{...row(2,"Unsafe"),path:invalid}]),undefined);
  }
});
