import {test} from "node:test";
import assert from "node:assert/strict";
import {sampleRoute,studioMarket} from "../../lib/drops/market";
import {empty,isDraft} from "../../lib/drops/setup";
test("[#476 RD-01] D-1 D-7 S-3 T-5 T-73 public samples cannot enter the hosted catalog",()=>{
  assert.ok(studioMarket({VERCEL_ENV:"preview"}));
  assert.ok(!studioMarket({HD_LOOPBACK_TEST:"1"}));
  for(const path of ["/creator/leo","/from/maya","/d/demo","/approved-video/haleem.webm","/pickup/review","/api/local-drops","/feed-preview/demo.jpg","/local-feed"])assert.ok(sampleRoute(path),path);
  for(const path of ["/passes","/pickup","/studio/drops","/api/studio-drafts"])assert.ok(!sampleRoute(path),path);
  assert.ok(isDraft(empty));assert.ok(isDraft({...empty,cuisine:"Indian"}));assert.ok(!isDraft({...empty,cuisine:"Pizza"}));
});
