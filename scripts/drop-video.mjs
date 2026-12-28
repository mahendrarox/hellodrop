// Offline only. Use a local iPhone clip and a new private output directory.
import {createHash} from "node:crypto";
import {execFileSync} from "node:child_process";
import {readFileSync,writeFileSync,realpathSync,statSync,mkdirSync,rmSync,mkdtempSync,copyFileSync,chmodSync} from "node:fs";
import {dirname,join,resolve,relative,isAbsolute,sep} from "node:path";
import {fileURLToPath} from "node:url";
import {tmpdir} from "node:os";

const repo=resolve(dirname(fileURLToPath(import.meta.url)),"..");
const digest=path=>createHash("sha256").update(readFileSync(path)).digest("hex");
const upright="Turn your phone upright and film again.";
const short="Video is too short. Use at least 6 seconds.";
const big="Video is too big. Use a file under 4 MB.";
function check(ok,message){if(!ok)throw Error(message);}
export function plan(stream,bytes,brief){
  const {width:w,height:h,duration,side_data_list:side=[],sample_aspect_ratio:sar}=stream;
  const angle=Number(side.find(x=>x.rotation!==undefined)?.rotation??0);
  check(Number.isInteger(angle)&&angle%90===0,"Unsupported rotation");
  const [width,height]=angle%180===0?[w,h]:[h,w];
  check(Number.isSafeInteger(bytes)&&bytes>0,"Use a local MP4 or MOV.");
  check(Number.isSafeInteger(width)&&Number.isSafeInteger(height)&&width>0&&height>0&&
    width*height<=36_000_000&&(!sar||sar==="1:1"||sar==="N/A"),"Use a clip with square pixels.");
  check(width<height,upright);
  check(Number.isFinite(Number(duration))&&Number(duration)>=6,short);
  const start=brief?.start??0;
  check(Number.isFinite(start)&&start>=0,"Supply a non-negative start time.");
  const frames=Math.floor((Number(duration)-start)*30+1e-7);
  check(Number.isSafeInteger(frames)&&frames>=180,short);
  check(brief?.rights===true,"Confirm permission for this clip.");
  return {start,seconds:Math.min(300,frames)/30};
}
function run(command,args,cwd){
  try{return execFileSync(command,args,{cwd,timeout:180_000,stdio:["ignore","pipe","pipe"],maxBuffer:1_000_000,encoding:"utf8"});}
  catch{throw Error(command+" failed. Check the clip and local codecs.");}
}
function inspect(path,cwd,source=false){
  return JSON.parse(run("ffprobe",["-v","error","-protocol_whitelist","file",...(source?["-f","mov"]:[]),
    "-show_streams","-show_format","-of","json",path],cwd));
}
function encode(cwd,args){
  run("ffmpeg",["-hide_banner","-loglevel","error","-nostdin","-n","-xerror","-threads","2","-filter_threads","2",
    "-protocol_whitelist","file","-f","mov",...args],cwd);
}
function to709(v){
  // iPhone Dolby Vision profile 8.4 uses an HLG base layer. Convert light
  // levels in linear RGB before the SDR transfer, not just the output tags.
  const transfer=v.color_transfer;
  const hdr=["arib-std-b67","smpte2084"].includes(transfer);
  if(hdr){
    return ["zscale=matrixin=bt2020nc:primariesin=bt2020:transferin="+transfer+":transfer=linear:npl=100",
      "format=gbrpf32le","zscale=primaries=bt709","tonemap=tonemap=mobius:param=0.3:desat=2",
      "zscale=transfer=bt709:matrix=bt709:range=limited:dither=error_diffusion","format=yuv420p"];
  }
  check(!v.side_data_list?.some(x=>x.dv_profile),"Cannot identify the HDR base layer.");
  const input=[["matrixin",v.color_space],["primariesin",v.color_primaries],["transferin",transfer]]
    .filter(([,s])=>!s||s==="unknown"||s==="unspecified").map(([key])=>key+"=bt709");
  return ["zscale="+[...input,"matrix=bt709","primaries=bt709","transfer=bt709","range=limited"].join(":"),"format=yuv420p"];
}
export function verifyOutput(probe,seconds,bytes,audio){
  const {streams,format}=probe,[v,a]=streams;
  check(bytes>0&&bytes<4_000_000,big);
  check(streams.length===(audio?2:1)&&v.codec_name==="h264"&&v.pix_fmt==="yuv420p"&&
    v.width===720&&v.height===1280&&v.sample_aspect_ratio==="1:1"&&v.avg_frame_rate==="30/1"&&
    v.color_space==="bt709"&&v.color_primaries==="bt709"&&v.color_transfer==="bt709"&&
    !v.side_data_list?.some(x=>x.rotation)&&Number(v.nb_frames)===Math.round(seconds*30)&&
    Number(v.duration)>=6&&Number(v.duration)<=15&&Math.abs(Number(format.duration)-seconds)<0.06&&
    (!audio||a.codec_name==="aac"&&Number(a.duration)>0),"Unexpected output format or duration.");
}
function outside(path){
  const rel=relative(repo,path);
  check(isAbsolute(rel)||rel===".."||rel.startsWith(".."+sep),"Keep private material outside the repository");
}
export function render(input,brief,destination){
  const path=realpathSync(input),file=statSync(path);
  outside(path);
  check(file.isFile()&&file.size>0&&/\.(mov|mp4)$/i.test(path),"Use a local MP4 or MOV.");
  check(brief?.rights===true,"Confirm permission for this clip.");
  const dest=resolve(destination);
  outside(realpathSync(dirname(dest)));
  const tmp=mkdtempSync(join(tmpdir(),"hd-video-"));
  let created=false;
  try{
    const src=join(tmp,"source.mp4");
    copyFileSync(path,src);
    const {streams}=inspect(src,tmp,true);
    const clips=streams.filter(s=>s.codec_type==="video"&&!s.disposition?.attached_pic);
    check(clips.length===1,"Use exactly one video track.");
    const v=clips[0],audio=streams.some(s=>s.codec_type==="audio");
    const {start,seconds}=plan(v,statSync(src).size,brief);
    // FFmpeg applies display rotation before filtering. Scale both axes
    // together, cropping the edges equally instead of distorting the dish.
    const filters=["fps=30","scale=720:1280:force_original_aspect_ratio=increase:force_divisible_by=2",
      "crop=720:1280","setsar=1",...to709(v),"tpad=stop_mode=clone:stop_duration=0.05"];
    encode(tmp,["-ss",String(start),"-i",src,"-map","0:"+v.index,"-map","0:a:0?","-sn","-dn",
      "-map_metadata","-1","-map_chapters","-1","-t",String(seconds),"-vf",filters.join(","),
      "-c:v","libx264","-preset","fast","-threads","2","-pix_fmt","yuv420p","-movflags","+faststart",
      "-colorspace","bt709","-color_primaries","bt709","-color_trc","bt709","-color_range","tv",
      "-crf","20","-maxrate","2500k","-bufsize","2500k","-c:a","aac","-ac","2","-b:a","128k","feed.mp4"]);
    const output=inspect("feed.mp4",tmp);
    verifyOutput(output,seconds,statSync(join(tmp,"feed.mp4")).size,audio);
    // Take the cover from the final cropped, tone-mapped frames.
    encode(tmp,["-ss",String(seconds/3),"-i","feed.mp4","-map","0:v:0","-map_metadata","-1","-an",
      "-frames:v","1","-vf","scale=720:1280:in_color_matrix=bt709:out_color_matrix=bt601",
      "-c:v","libwebp","-quality","84","cover.webp"]);
    const poster=inspect("cover.webp",tmp).streams[0];
    check(poster.codec_name==="webp"&&poster.width===720&&poster.height===1280,"Invalid cover.");
    const assets={};
    for(const name of ["feed.mp4","cover.webp"]){
      const p=join(tmp,name);
      assets[name]={bytes:statSync(p).size,sha256:digest(p)};
    }
    const manifest={status:"pending_review",start,seconds,audio,assets};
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
    check(input&&copy&&output,"Usage: node scripts/drop-video.mjs source.mov brief.json new-folder");
    outside(realpathSync(copy));
    const m=render(input,JSON.parse(readFileSync(copy,"utf8")),output);
    console.log("Ready for review. One "+m.seconds+"s video "+(m.audio?"with AAC sound":"without sound")+" and cover.");
  }catch(e){console.error("No publish. "+(e.code?"Check input files and use a new output directory.":e.message));process.exitCode=1;}
}
