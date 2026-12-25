import {api} from "./use-draft";

const limitMB=()=>location.hostname==="staging-studio.hellodrop.ai"?4:12;

async function send(blob:Blob){
  if(blob.size>limitMB()*1024*1024)throw Error("Choose a file up to "+limitMB()+" MB.");
  const res=await fetch(api,{method:"PUT",body:blob});
  if(!res.ok)throw Error("Upload failed. Choose JPEG, PNG, WebP or MP4.");
  return (await res.json()).id as string;
}

export async function upload(file:File) {
  if(file.type!=="video/mp4")return {poster:await send(file),video:""};
  if(file.size>limitMB()*1024*1024)throw Error("Choose a file up to "+limitMB()+" MB.");
  const clip=document.createElement("video");
  clip.muted=true;
  clip.playsInline=true;
  const src=URL.createObjectURL(file);
  try{
    await new Promise<void>((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error("Could not read this clip.")),15000);
      clip.onloadeddata=()=>{clearTimeout(timer);resolve();};
      clip.onerror=()=>{clearTimeout(timer);reject(Error("Choose a playable MP4."));};
      clip.src=src;
      clip.load();
    });
    const canvas=document.createElement("canvas");
    const scale=Math.min(1,1200/Math.max(clip.videoWidth,clip.videoHeight));
    canvas.width=clip.videoWidth*scale;
    canvas.height=clip.videoHeight*scale;
    canvas.getContext("2d")!.drawImage(clip,0,0,canvas.width,canvas.height);
    const cover=await new Promise<Blob|null>(done=>canvas.toBlob(done,"image/jpeg",0.9));
    if(!cover)throw Error("Could not create a video poster.");
    return {poster:await send(cover),video:await send(file)};
  } finally {URL.revokeObjectURL(src);}
}
