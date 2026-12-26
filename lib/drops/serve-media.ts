export function serveMedia(req:Request,item:{bytes:Uint8Array;mime:string}){
    const bytes=new Uint8Array(item.bytes);
    const headers=new Headers({"Content-Type":item.mime,"X-Content-Type-Options":"nosniff",
      "Cache-Control":"private, no-store","Content-Security-Policy":"default-src 'none'","Accept-Ranges":"bytes"});
    const range=req.headers.get("range");
    if(!range)return new Response(bytes,{headers});
    // Mobile video players request a small initial byte range before playback.
    const match=/^bytes=(\d*)-(\d*)$/.exec(range);
    const start=match?.[1]?Number(match[1]):Math.max(0,bytes.length-Number(match?.[2]));
    const end=match?.[1]&&match[2]?Math.min(Number(match[2]),bytes.length-1):bytes.length-1;
    if(!match||start>end||!Number.isSafeInteger(start)){
      headers.set("Content-Range","bytes */"+bytes.length);
      return new Response(null,{status:416,headers});
    }
    headers.set("Content-Range","bytes "+start+"-"+end+"/"+bytes.length);
    return new Response(bytes.slice(start,end+1),{headers,status:206});
}
