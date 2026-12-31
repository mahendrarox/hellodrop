export function serveMedia(req:Request,item:{bytes:Uint8Array;mime:string}){
  const {bytes,mime}=item;
  const headers=new Headers({"Content-Type":mime,"X-Content-Type-Options":"nosniff",
    "Cache-Control":"private, no-store","Content-Security-Policy":"default-src 'none'","Accept-Ranges":"bytes"});
  const range=req.headers.get("range");
  let start=0,end=bytes.length-1;
  if(range){
    // Safari probes a few bytes, then may ask for the entire remaining range.
    const match=/^bytes=(\d*)-(\d*)$/.exec(range);
    start=match?.[1]?Number(match[1]):Math.max(0,bytes.length-Number(match?.[2]));
    if(match?.[1]&&match[2])end=Math.min(Number(match[2]),end);
    if(!match||start>end||!Number.isSafeInteger(start)){
      headers.set("Content-Range","bytes */"+bytes.length);
      return new Response(null,{status:416,headers});
    }
    headers.set("Content-Range","bytes "+start+"-"+end+"/"+bytes.length);
  }
  headers.set("Content-Length",String(end-start+1));
  const init={headers,status:range?206:200};
  if(mime!=="video/mp4")return new Response(new Uint8Array(bytes.subarray(start,end+1)),init);
  // Keep large MP4 responses streaming, including open-ended 206 responses.
  // Pull one bounded chunk at a time without copying the whole media row.
  return new Response(new ReadableStream<Uint8Array>({
    pull(controller){
      const next=Math.min(start+64*1024,end+1);
      controller.enqueue(bytes.subarray(start,next));
      start=next;
      if(start>end)controller.close();
    }
  }),init);
}
