// Run on the operator machine with FFmpeg. All inputs are temporary test
// patterns and tones. No source footage or output assets belong in Git.
import {test} from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,rmSync,readdirSync,statSync,existsSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {render} from "../../scripts/drop-video.mjs";

const generate=(...args)=>execFileSync("ffmpeg",["-v","error","-nostdin","-filter_threads","2",...args]);
function pattern(path,size,seconds,hdr){
  const input=["-f","lavfi","-i","testsrc2=s="+size+":r=30:d="+seconds];
  const audio=hdr?["-f","lavfi","-i","sine=frequency=660:duration="+seconds,"-c:a","aac"]:[];
  const video=hdr?["-vf","zscale=matrixin=bt709:primariesin=bt709:transferin=bt709:matrix=bt2020nc:primaries=bt2020:transfer="+hdr+":npl=100,format=yuv420p10le",
    "-c:v","libx265","-x265-params","pools=none:log-level=error","-tag:v","hvc1",
    "-color_trc",hdr,"-colorspace","bt2020nc","-color_primaries","bt2020"]:["-c:v","libx264"];
  generate(...input,...audio,...video,"-threads","2","-preset","ultrafast","-metadata","location=+10.1234-030.1234/",path);
}
const probe=path=>JSON.parse(execFileSync("ffprobe",["-v","error","-show_format","-show_streams","-of","json",path]));
const brief={rights:true,start:0};
test("[#458 RD-01] K-7 K-8 T-7 T-9 MOV HDR, AAC, silent MP4, rotation and exact frame limits",()=>{
  const dir=mkdtempSync(join(tmpdir(),"hd-chart-"));
  try{
    for(const [index,transfer] of ["arib-std-b67","smpte2084"].entries()){
      const clip=join(dir,index+".mov"),out=join(dir,"cut"+index);
      pattern(clip,"360x640",index?10:16,transfer);
      assert.equal(probe(clip).streams[0].color_transfer,transfer);
      const m=render(clip,{...brief,start:index?0:4},out);
      assert.equal(m.seconds,10);
      assert.deepEqual(readdirSync(out).sort(),["cover.webp","feed.mp4","review.json"]);
      const file=join(out,"feed.mp4");
      const {streams:[v,a],format}=probe(file);
      assert.ok(statSync(file).size<4000000);
      assert.equal(format.tags.location,undefined);
      assert.deepEqual([v.width,v.height,v.codec_name,v.avg_frame_rate,v.nb_frames,a.codec_name],[720,1280,"h264","30/1","300","aac"]);
      assert.deepEqual([v.color_space,v.color_transfer,v.color_primaries],["bt709","bt709","bt709"]);
      const sound=generate("-i",file,"-t","0.5","-vn","-f","s16le","pipe:1");
      assert.ok(sound.some(b=>b!==0));
      const colors=generate("-i",file,"-frames:v","1","-vf","scale=90:160","-pix_fmt","rgb24","-f","rawvideo","pipe:1");
      assert.ok(colors.some((r,i)=>i%3===0&&r>colors[i+1]+80));
      assert.ok(colors.some((r,i)=>i%3===0&&colors[i+1]>r+80));
      const cover=probe(join(out,"cover.webp")).streams[0];
      assert.deepEqual([cover.width,cover.height],[720,1280]);
    }
    const wide=join(dir,"wide.mp4"),upright=join(dir,"upright.mp4");
    pattern(wide,"320x180",8.2);
    assert.throws(()=>render(wide,brief,join(dir,"bad")),/upright/);
    generate("-display_rotation:v:0","90","-i",wide,"-c","copy",upright);
    const cut=join(dir,"rotated");
    const manifest=render(upright,{...brief,start:2.2},cut);
    assert.equal(manifest.audio,false);
    const video=probe(join(cut,"feed.mp4")).streams;
    assert.equal(video.length,1);assert.equal(video[0].nb_frames,"180");
    const small=join(dir,"small.mp4");
    pattern(small,"180x320",5);
    assert.throws(()=>render(small,brief,join(dir,"bad")),/too short/);
    assert.equal(existsSync(join(dir,"bad")),false);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
