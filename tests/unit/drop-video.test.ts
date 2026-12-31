import {test} from "node:test";
import assert from "node:assert/strict";
import {plan,render,verifyOutput} from "../../scripts/drop-video.mjs";
import {rejectUpload,videoProblem} from "../../lib/drops/upload-limit";

const portrait={duration:"8.00",width:396,height:792};
const brief={rights:true,start:0};
test("[#458 RD-01] K-7 K-8 N-2 T-7 T-9 one cut, rotation, source timing and exact feed format",()=>{
  for(const [duration,seconds] of [[6,6],[8,8],[10,10],[15,10],[16,10],[60,10]]){
    assert.deepEqual(plan({...portrait,duration},51_000_000,brief),{start:0,seconds});
  }
  const rotated={width:1280,height:720,duration:"42",side_data_list:[{rotation:-90}]};
  assert.equal(plan(rotated,1000,{...brief,start:36}).seconds,6);
  const fractional={...brief,start:2.2};
  assert.equal(plan({...portrait,duration:"8.2"},1234,fractional).seconds,6);
  assert.throws(()=>plan({...portrait,duration:"8.199999"},1234,fractional),/too short/);
  for(const change of [{duration:5},{width:792},{height:100},{sample_aspect_ratio:"2:1"},
    {side_data_list:[{rotation:90}]},{duration:"N/A"},{width:8000,height:9000}]){
    assert.throws(()=>plan({...portrait,...change},1234,brief));
  }
  for(const bytes of [0,-5])assert.throws(()=>plan(portrait,bytes,brief));
  for(const start of [2.1,-1,"0",Infinity])assert.throws(()=>plan(portrait,1234,{...brief,start}));
  assert.throws(()=>plan(portrait,1234,{rights:"true"}),/permission/);
  assert.throws(()=>render("public/feed-preview/biryani.mp4",brief,"."),/outside/);
  const v={width:720,height:1280,duration:"10",avg_frame_rate:"30/1",nb_frames:"300",
    codec_name:"h264",pix_fmt:"yuv420p",sample_aspect_ratio:"1:1",color_space:"bt709",color_primaries:"bt709",color_transfer:"bt709"};
  const a={codec_name:"aac",duration:"10"};
  const check=(streams:unknown[],bytes=3999999,audio=false)=>verifyOutput({streams,format:{duration:10}},10,bytes,audio);
  check([v]);check([v,a],3999999,true);
  assert.throws(()=>check([v],4000000),/too big/);
  assert.throws(()=>check([v],4000,true));
  assert.throws(()=>check([v,{...a,codec_name:"mp3"}],4000,true));
  for(const change of [{width:719},{height:720},{avg_frame_rate:"24/1"},{nb_frames:"299"},
    {color_transfer:"arib-std-b67"},{codec_name:"hevc"},{pix_fmt:"yuv444p"}]){
    assert.throws(()=>check([{...v,...change}]));
  }
});

test("[#533 RD-01] [#458 RD-02] K-7 K-9 T-62 Studio accepts 6–20.5 seconds and rejects sideways, too long or too big",async()=>{
  for(const seconds of [6,10,15,15.001,19,20,20.001,20.5])assert.equal(videoProblem(8000000,seconds,720,1280),undefined);
  assert.equal(videoProblem(5000,5,720,1280),"Video is too short. Use at least 6 seconds.");
  for(const seconds of [20.501,21])assert.equal(videoProblem(5000,seconds,720,1280),"Video is too long. Use 20 seconds or less.");
  assert.equal(videoProblem(5000,10,1280,720),"Turn your phone upright and film again.");
  assert.ok(videoProblem(5000,NaN,720,1280));
  for(const hosted of [false,true]){
    for(const bytes of [3999999,4000000,4000001,4194304,7999999,8000000])
      assert.equal(rejectUpload(bytes,hosted,"video/mp4"),undefined);
    assert.equal(rejectUpload(4000000,hosted,"image/webp"),undefined);
    for(const bytes of [8000001,8388608]){
      const message="Video is too big. Use a file up to 8 MB.";
      assert.equal(videoProblem(bytes,10,720,1280),message);
      const response=rejectUpload(bytes,hosted,"video/mp4");
      assert.equal(response?.status,413);
      assert.deepEqual(await response?.json(),{error:message});
    }
  }
});
