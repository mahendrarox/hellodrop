import {videoMaxBytes,videoSizeMessage,videoProblem,videoPartBytes,videoRetryMessage,videoFormatMessage} from "../../../../lib/drops/upload-limit";
import {api} from "./use-draft";

// Each request fits the hosted function body budget. A prefix is never media.
async function sendVideo(file:File){
  const part=async(body:Blob,step:"first"|"last"|"single",prefix?:string)=>{
    const headers=new Headers({"Content-Type":"video/mp4"});
    if(prefix)headers.set("X-Video-Prefix",prefix);
    const res=await fetch(step==="single"?api:api+"?videoPart="+step,{method:"PUT",headers,body})
      .catch(()=>{throw Error(videoRetryMessage);});
    const data=await res.json().catch(()=>null);
    if(!res.ok||typeof data?.id!=="string"){
      if(res.status===413)throw Error(videoSizeMessage);
      if(res.status===415&&typeof data?.error==="string")throw Error(data.error);
      throw Error(videoRetryMessage);
    }
    return data.id as string;
  };
  if(file.size<=videoPartBytes)return part(file,"single");
  const prefix=await part(file.slice(0,videoPartBytes),"first");
  return part(file.slice(videoPartBytes),"last",prefix);
}

async function send(blob:Blob,limitMB:number){
  if(blob.size>limitMB*1024*1024)throw Error("Choose a file up to "+limitMB+" MB.");
  const res=await fetch(api,{method:"PUT",body:blob});
  if(res.status===413)throw Error("File too large. Reduce the photo to "+limitMB+" MB or less.");
  if(!res.ok)throw Error("Upload failed. Choose JPEG, PNG, WebP or MP4.");
  return (await res.json()).id as string;
}

async function photo(file:File){
  const heic=/^image\/hei[cf]$/i.test(file.type)||/\.hei[cf]$/i.test(file.name);
  if(!heic && file.size<=4*1024*1024)return file;
  if(file.size>32*1024*1024)throw Error("Choose a photo under 32 MB.");
  const src=URL.createObjectURL(file);
  try {
    const img=new Image();
    img.src=src;
    await img.decode().catch(()=>{throw Error("Cannot open this photo. Export it as a JPEG and try again.");});
    const canvas=document.createElement("canvas");
    const ctx=canvas.getContext("2d");
    if(!ctx)throw Error("Cannot resize this photo. Try a smaller JPEG.");
    for(const edge of [2048,1536,1024]){
      const scale=Math.min(1,edge/Math.max(img.naturalWidth,img.naturalHeight));
      canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
      canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
      ctx.fillStyle="#fff";
      ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(img,0,0,canvas.width,canvas.height);
      const jpeg=await new Promise<Blob|null>(done=>canvas.toBlob(done,"image/jpeg",0.86));
      if(jpeg && jpeg.size<=4*1024*1024)return jpeg;
    }
    throw Error("Could not shrink this photo. Choose a smaller JPEG.");
  } finally {URL.revokeObjectURL(src);}
}

export async function upload(file:File,limitMB:number) {
  if(file.type.startsWith("video/") && file.type!=="video/mp4")
    throw Error("Export your video as an MP4 and try again.");
  if(file.type!=="video/mp4")return {poster:await send(await photo(file),limitMB),video:""};
  if(file.size>videoMaxBytes)throw Error(videoSizeMessage);
  const clip=document.createElement("video");
  clip.preload="auto";
  clip.muted=true;
  clip.playsInline=true;
  const src=URL.createObjectURL(file);
  try{
    await new Promise<void>((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error("Could not read this clip.")),15000);
      clip.onloadeddata=()=>{clearTimeout(timer);resolve();};
      clip.onerror=()=>{clearTimeout(timer);reject(Error(videoFormatMessage));};
      clip.src=src;
      clip.load();
    });
    const problem=videoProblem(file.size,clip.duration,clip.videoWidth,clip.videoHeight);
    if(problem)throw Error(problem);
    // Capture the same point in the approved clip as the offline cover.
    await new Promise<void>((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error("Could not create a video poster.")),10000);
      clip.onseeked=()=>{clearTimeout(timer);resolve();};
      clip.onerror=()=>{clearTimeout(timer);reject(Error(videoFormatMessage));};
      clip.currentTime=clip.duration/3;
    });
    const canvas=document.createElement("canvas");
    const scale=Math.min(1,1280/Math.max(clip.videoWidth,clip.videoHeight));
    canvas.width=Math.round(clip.videoWidth*scale);
    canvas.height=Math.round(clip.videoHeight*scale);
    canvas.getContext("2d")!.drawImage(clip,0,0,canvas.width,canvas.height);
    const cover=await new Promise<Blob|null>(done=>canvas.toBlob(done,"image/jpeg",0.9));
    if(!cover)throw Error("Could not create a video poster.");
    const video=await sendVideo(file);
    return {poster:await send(cover,limitMB),video};
  } finally {URL.revokeObjectURL(src);}
}
