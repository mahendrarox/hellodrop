// Decimal MB for video. Photos keep their existing local and hosted budgets.
export const uploadLimitMB=(hosted:boolean)=>hosted?4:12;
export const videoMaxBytes=8_000_000;
export const videoPartBytes=videoMaxBytes/2;
export const videoSizeMessage="Video is too big. Use a file up to 8 MB.";
export const videoFormatMessage="This video format won't play on every phone. Export it as MP4 (H.264) and try again.";
export const videoRetryMessage="Video upload failed. Try again or choose a smaller MP4.";

export function rejectUpload(length:number,hosted:boolean,mime?:string|null){
  const video=mime==="video/mp4";
  const max=video?videoMaxBytes:uploadLimitMB(hosted)*1024*1024;
  if(Number.isSafeInteger(length)&&length>0&&length<=max)return;
  return Response.json({error:video?videoSizeMessage:"File too large or missing length."},
    {status:413,headers:{"Cache-Control":"private, no-store"}});
}

export function videoProblem(bytes:number,seconds:number,width:number,height:number){
  if(bytes>videoMaxBytes)return videoSizeMessage;
  if(!Number.isFinite(seconds)||!width||!height)return "Choose a playable MP4.";
  if(width>=height)return "Turn your phone upright and film again.";
  if(seconds<6)return "Video is too short. Use at least 6 seconds.";
  if(seconds>20.5)return "Video is too long. Use 20 seconds or less.";
}
