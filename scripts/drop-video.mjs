// Private, offline operator tool. No shell, URL inputs, uploads or publish step.
import {createHash} from "node:crypto";
import {execFileSync} from "node:child_process";
import {readFileSync, writeFileSync, realpathSync, statSync, mkdirSync, rmSync, mkdtempSync, copyFileSync, chmodSync} from "node:fs";
import {basename, dirname, join, resolve, relative, isAbsolute, sep} from "node:path";
import {fileURLToPath} from "node:url";
import {tmpdir} from "node:os";
const repo=resolve(dirname(fileURLToPath(import.meta.url)),"..");
const digest=path=>createHash("sha256").update(readFileSync(path)).digest("hex");
function check(ok,message){if(!ok)throw Error(message);}
export function plan(stream,bytes,brief){
  const {width:w,height:h,duration,side_data_list:side=[],sample_aspect_ratio:sar}=stream;
  const angle=Number(side.find(x=>x.rotation!==undefined)?.rotation??0);
  check(Number.isInteger(angle)&&angle%90===0,"Unsupported rotation");
  const [width,height]=angle%180===0?[w,h]:[h,w];
  check(Number.isSafeInteger(bytes)&&bytes>0&&bytes<=30_000_000,"Use a local clip up to 30 MB");
  check(Number.isSafeInteger(width)&&Number.isSafeInteger(height)&&width>=240&&width<height&&
    width*height<=12_000_000&&width*3>=height&&(!sar||sar==="1:1"||sar==="N/A"),"Use a portrait clip with square pixels");
  check(Number.isFinite(Number(duration))&&Number(duration)>=6,"At least six seconds of footage required");
  const start=brief?.start??0;
  check(Number.isFinite(start)&&start>=0,"Supply a non-negative start time");
  // Round down once, allowing only a few nanoseconds of decimal noise.
  // The six-second gate and both outputs must use the same frame count.
  const frames=Math.floor((Number(duration)-start)*30+1e-7);
  check(Number.isSafeInteger(frames)&&frames>=180,"Start leaves less than six seconds");
  check(brief?.rights===true,"Confirm rights for both channels");
  for(const [field,max] of [["dish",28],["location",30],["disclosure",32],["action",28]]){
    const s=brief[field];
    check(typeof s==="string"&&s===s.trim()&&s.length>0&&s.length<=max&&/^[\x20-\x7e]+$/.test(s),"Supply short, single-line copy for "+field);
  }
  const available=frames/30;
  const web=Math.min(8,available), footage=Math.min(16,available);
  return {start,web,footage,social:Math.max(10,footage+3)};
}

function run(command,args,cwd){
  try{return execFileSync(command,args,{cwd,timeout:180_000,stdio:["ignore","pipe","pipe"],maxBuffer:1_000_000,encoding:"utf8"});}
  catch{throw Error(command+" failed. Check the clip and local codecs.");}
}
function inspect(path,cwd,source=false){
  return JSON.parse(run("ffprobe",["-v","error","-protocol_whitelist","file",...(source?["-f","mov"]:[]),
    "-show_streams","-of","json",path],cwd)).streams;
}
function encode(cwd,src,options){
  run("ffmpeg",["-hide_banner","-loglevel","error","-nostdin","-n","-xerror","-threads","2","-filter_threads","2",
    "-protocol_whitelist","file","-f","mov","-i",src,"-map","0:v:0","-map_metadata","-1","-map_chapters","-1",
    "-an","-sn","-dn",...options],cwd);
}
function textLayer(field,y,size,color,from=0){
  return "drawtext=font='DejaVu Sans':textfile="+field+".txt:expansion=none:fontcolor="+color+
    ":fontsize="+size+":x=(w-tw)/2:y="+y+":enable='gte(t,"+from+")'";
}
export function verifyOutput(streams,seconds,bytes,web){
  const v=streams[0];
  check(streams.length===1&&v.codec_name==="h264"&&v.pix_fmt==="yuv420p"&&v.width<v.height&&
    Math.abs(Number(v.duration)-seconds)<.06&&Number(v.duration)>=(web?6:10)&&Number(v.duration)<=(web?10:20)&&
    bytes>0&&bytes<=(web?1_100_000:12_000_000),"Unexpected output format, duration or size");
}
function outside(path){
  const rel=relative(repo,path);
  check(isAbsolute(rel)||rel===".."||rel.startsWith(".."+sep),"Keep private material outside the repository");
}
export function render(input,brief,destination){
  const path=realpathSync(input),file=statSync(path);
  outside(path);
  check(file.isFile()&&file.size>0&&file.size<=30_000_000&&/\.(mov|mp4)$/i.test(path),"Use a local MP4 or MOV up to 30 MB");
  const dest=resolve(destination);
  outside(realpathSync(dirname(dest)));
  const tmp=mkdtempSync(join(tmpdir(),"hd-video-"));
  let created=false;
  try{
    const src=join(tmp,"source.mp4");
    copyFileSync(path,src);
    const streams=inspect(src,tmp,true).filter(s=>s.codec_type==="video");
    check(streams.length===1&&!streams[0].disposition?.attached_pic,"Use exactly one video track");
    const {start,web,footage,social}=plan(streams[0],statSync(src).size,brief);
    const trim=seconds=>"trim=start="+start+":duration="+seconds+",setpts=PTS-STARTPTS,fps=30";
    const h264=["-c:v","libx264","-preset","fast","-threads","2","-pix_fmt","yuv420p","-movflags","+faststart"];
    encode(tmp,src,["-vf",trim(web)+",scale='min(iw,540)':-2,setsar=1",...h264,
      "-crf","21","-maxrate","850k","-bufsize","900k","loop.mp4"]);
    encode(tmp,src,["-ss",String(start+web/3),"-frames:v","1","-vf","scale='min(iw,540)':-2,setsar=1",
      "-c:v","libwebp","-quality","76","poster.webp"]);
    const poster=inspect("poster.webp",tmp)[0];
    check(poster.codec_name==="webp"&&poster.width<poster.height&&statSync(join(tmp,"poster.webp")).size<150000,"Poster outside budget");
    for(const key of ["dish","location","disclosure","action"])writeFileSync(join(tmp,key+".txt"),brief[key]);
    // Draw copy from literal text files, never interpolate the brief into a filter expression.
    const size=(field,max)=>Math.min(max,Math.floor(660/brief[field].length));
    const layers=[trim(footage),"scale=720:1280:force_original_aspect_ratio=decrease:force_divisible_by=2",
      "pad=720:1280:(ow-iw)/2:(oh-ih)/2:black","setsar=1","tpad=stop_mode=clone:stop_duration="+(social-footage),
      "drawbox=0:0:iw:145:black@0.66:fill",textLayer("disclosure",80,size("disclosure",30),"white"),
      "drawbox=0:871:iw:409:black@0.83:fill","drawbox=328:913:64:7:0xF93A25:fill",
      textLayer("location",945,size("location",30),"0xFFDA75"),textLayer("dish",999,size("dish",56),"white"),
      textLayer("action",1092,size("action",34),"white",Math.max(0,footage-1))];
    encode(tmp,src,["-vf",layers.join(","),"-t",String(social),...h264,"-crf","21","-maxrate","2800k","-bufsize","3M","social.mp4"]);
    const assets={};
    for(const name of ["loop.mp4","poster.webp","social.mp4"]){
      const p=join(tmp,name),bytes=statSync(p).size;
      if(name!=="poster.webp")verifyOutput(inspect(name,tmp),name==="loop.mp4"?web:social,bytes,name==="loop.mp4");
      assets[name]={bytes,sha256:digest(p)};
    }
    const manifest={status:"pending_review",source:digest(src),start,web,social,assets,
      copy:Object.fromEntries(["dish","location","disclosure","action"].map(k=>[k,brief[k]]))};
    mkdirSync(dest,{mode:0o700});created=true;
    for(const name of Object.keys(assets)){copyFileSync(join(tmp,name),join(dest,name));chmodSync(join(dest,name),0o600);}
    writeFileSync(join(dest,"review.json"),JSON.stringify(manifest,null,2)+"\n",{mode:0o600});
    return manifest;
  }catch(error){if(created)rmSync(dest,{recursive:true,force:true});throw error;}
  finally{rmSync(tmp,{recursive:true,force:true});}
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    const [, , input,copy,output]=process.argv;
    check(input&&copy&&output,"Usage: node scripts/drop-video.mjs source.mp4 brief.json new-folder");
    outside(realpathSync(copy));
    const m=render(input,JSON.parse(readFileSync(copy,"utf8")),output);
    console.log("Private drafts ready for review. Web "+m.web+"s, social "+m.social+"s.");
  }catch(e){console.error("No publish. "+(e.code?"Check input files and use a new output directory.":e.message));process.exitCode=1;}
}
