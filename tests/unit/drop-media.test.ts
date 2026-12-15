import test from "node:test";
import assert from "node:assert/strict";
import { getDrop1Media, DROP1_VIDEO, DROP1_POSTER } from "../../lib/drops/drop1-media.server";
import { shouldPlayDropVideo, tryDropPlayback } from "../../lib/drops/drop-media";
test("[#288 RD-02] only the exact matched approved asset pair enables the player", () => {
  assert.equal(getDrop1Media(() => false), undefined);
  assert.equal(getDrop1Media(p => p === DROP1_VIDEO), undefined);
  assert.equal(getDrop1Media(p => p === DROP1_POSTER), undefined);
  assert.deepEqual(getDrop1Media(() => true), { src: DROP1_VIDEO, poster: DROP1_POSTER });
});
test("[#288 RD-03] autoplay policy pauses offscreen, hidden, reduced-motion and user-paused video", () => {
  assert.equal(shouldPlayDropVideo(true,true,false,"auto"),true);
  assert.equal(shouldPlayDropVideo(false,true,false,"play"),false);
  assert.equal(shouldPlayDropVideo(true,false,false,"play"),false);
  assert.equal(shouldPlayDropVideo(true,true,true,"auto"),false);
  assert.equal(shouldPlayDropVideo(true,true,true,"play"),true);
  assert.equal(shouldPlayDropVideo(true,true,false,"pause"),false);
});
test("[#288 RD-03] rejected or throwing playback is safe", async () => {
  assert.doesNotThrow(() => tryDropPlayback({play: () => Promise.reject(new Error("autoplay blocked"))}));
  assert.doesNotThrow(() => tryDropPlayback({play: () => {throw new Error("blocked");}}));
  await Promise.resolve();
});
