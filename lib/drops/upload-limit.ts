// Only the authenticated server decides whether a request is hosted or local.
export const uploadLimitMB=(hosted:boolean)=>hosted?4:12;
export function rejectUpload(length:number,hosted:boolean,mime?:string|null){
  if(mime==="video/mp4"&&length>=videoMaxBytes)return Response.json({error:videoSizeMessage},{status:413,headers:{"Cache-Control":"private, no-store"}});
  if(Number.isSafeInteger(length)&&length>0&&length<=uploadLimitMB(hosted)*1024*1024)return;
  return Response.json({error:"File too large or missing length."},{status:413,headers:{"Cache-Control":"private, no-store"}});
}

// Decimal MB. Keep the separate photo budget unchanged.
export const videoMaxBytes=4_000_000;
export const videoSizeMessage="Video is too big. Use a file under 4 MB.";
export function videoProblem(bytes:number,seconds:number,width:number,height:number){
  if(bytes>=videoMaxBytes)return videoSizeMessage;
  if(!Number.isFinite(seconds)||!width||!height)return "Choose a playable MP4.";
  if(width>=height)return "Turn your phone upright and film again.";
  if(seconds<6)return "Video is too short. Use at least 6 seconds.";
  if(seconds>15)return "Video is too long. Use 15 seconds or less.";
}
