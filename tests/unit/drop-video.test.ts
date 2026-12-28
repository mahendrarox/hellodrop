import {test} from "node:test";
import assert from "node:assert/strict";
import {plan,render,verifyOutput} from "../../scripts/drop-video.mjs";
const portrait={duration:"8.00",width:396,height:792};
const copy={rights:true,dish:"Biryani Test Tray",location:"Prosper, TX",disclosure:"Private demo",action:"Open the private test link"};
test("[#458 RD-01] K-7 K-8 N-2 T-7 T-9 portrait timing, rotation and size limits",()=>{
  assert.deepEqual(plan(portrait,30000000,copy),{start:0,web:8,footage:8,social:11});
  const fractional={...copy,start:2.2};
  assert.deepEqual(plan({...portrait,duration:"8.200000"},1234,fractional),
    {start:2.2,web:6,footage:6,social:10});
  assert.throws(()=>plan({...portrait,duration:"8.199999"},1234,fractional),/less than six seconds/);
  const rotated={width:1280,height:720,duration:"42",side_data_list:[{rotation:-90}]};
  assert.equal(plan(rotated,1000,{...copy,start:36}).web,6);
  for(const change of [{duration:5.99},{width:792},{height:100},{sample_aspect_ratio:"2:1"},
    {side_data_list:[{rotation:90}]},{duration:"N/A"},{width:4500,height:4600}]){
    assert.throws(()=>plan({...portrait,...change},1234,copy));
  }
  for(const bytes of [0,30000001,-5])assert.throws(()=>plan(portrait,bytes,copy));
  for(const start of [2.1,-1,"0",Infinity])assert.throws(()=>plan(portrait,1234,{...copy,start}));
  const stream={...portrait,codec_name:"h264",pix_fmt:"yuv420p"};
  verifyOutput([stream],8,900000,true);
  assert.throws(()=>verifyOutput([stream],8,1100001,true));
  assert.throws(()=>verifyOutput([stream,{codec_name:"aac"}],8,400000,true));
  for(const change of [{duration:7.2},{pix_fmt:"yuv444p"},{codec_name:"hevc"},{width:852}]){
    assert.throws(()=>verifyOutput([{...stream,...change}],8,900000,true));
  }
});
test("[#458 RD-02] K-7 K-9 T-62 separate private social output needs rights and literal review copy",()=>{
  for(const [duration,expected] of [[6,10],[8,11],[12,15],[19,19],[50,19]]){
    const clip={...portrait,duration};
    const {social}=plan(clip,821335,copy);
    assert.equal(social,expected);
    verifyOutput([{...clip,duration:social,codec_name:"h264",pix_fmt:"yuv420p"}],social,4000000,false);
  }
  for(const change of [{rights:"true"},{disclosure:""},{dish:"a".repeat(29)},{action:"line\nbreak"},{location:" "}])
    assert.throws(()=>plan(portrait,850000,{...copy,...change}));
  assert.throws(()=>render("public/feed-preview/biryani.mp4",copy,"."),/outside/);
});
