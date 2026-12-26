// Only the authenticated server decides whether a request is hosted or local.
export const uploadLimitMB=(hosted:boolean)=>hosted?4:12;
export function rejectUpload(length:number,hosted:boolean){
  if(Number.isSafeInteger(length)&&length>0&&length<=uploadLimitMB(hosted)*1024*1024)return;
  return Response.json({error:"File too large or missing length."},{status:413,headers:{"Cache-Control":"private, no-store"}});
}
