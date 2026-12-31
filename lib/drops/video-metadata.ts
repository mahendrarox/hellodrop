import {videoFormatMessage,videoProblem} from "./upload-limit";

// Structural check for a regular MP4, independent of the browser's MIME label.
// Parse only fixed paths; bound every read by its parent and limit box count.
export function mp4Problem(file:Buffer):string|undefined{
  let budget=4096;
  function boxes(start:number,end:number){
    const list:{kind:string;data:number;end:number}[]=[];
    while(start<end){
      if(--budget<0||end-start<8)throw Error();
      let size=file.readUInt32BE(start);
      const kind=file.toString("latin1",start+4,start+8);
      const header=size===1?16:8;
      if(size===1){
        if(end-start<16)throw Error();
        size=Number(file.readBigUInt64BE(start+8));
      }else if(size===0)size=end-start;
      if(size<header||size>end-start)throw Error();
      list.push({kind,data:start+header,end:start+size});
      start+=size;
    }
    return list;
  }
  type Box=ReturnType<typeof boxes>[number];
  const children=(b:Box)=>boxes(b.data,b.end);
  function one(list:Box[],kind:string,min=0){
    const matches=list.filter(b=>b.kind===kind);
    if(matches.length!==1||matches[0].end-matches[0].data<min)throw Error();
    return matches[0];
  }
  function longHeader(b:Box){
    const version=file[b.data];
    if(version>1||version===1&&b.end-b.data<32)throw Error();
    return version===1;
  }
  try{
    const root=boxes(0,file.length);
    if(root[0]?.kind!=="ftyp"||!root.some(b=>b.kind==="mdat"&&b.end>b.data))throw Error();
    const movie=children(one(root,"moov"));
    const mv=one(movie,"mvhd",20);
    const wide=longHeader(mv);
    const scale=file.readUInt32BE(mv.data+(wide?20:12));
    const duration=wide?Number(file.readBigUInt64BE(mv.data+24)):file.readUInt32BE(mv.data+16);
    if(!scale||!duration)throw Error();
    let found=false;
    for(const track of movie.filter(b=>b.kind==="trak")){
      const parts=children(track);
      const media=children(one(parts,"mdia"));
      const handler=one(media,"hdlr",12);
      if(file.toString("latin1",handler.data+8,handler.data+12)!=="vide")continue;
      if(found)throw Error();
      found=true;
      const tk=one(parts,"tkhd",84);
      const offset=tk.data+(longHeader(tk)?12:0);
      if(tk.end<offset+84)throw Error();
      const rotated=file.readInt32BE(offset+40)===0&&Math.abs(file.readInt32BE(offset+44))===65536;
      const w=file.readUInt32BE(offset+76),h=file.readUInt32BE(offset+80);
      const table=one(children(one(media,"minf")),"stbl");
      const stsd=one(children(table),"stsd",8);
      const descriptions=boxes(stsd.data+8,stsd.end);
      if(!descriptions.length||descriptions.length!==file.readUInt32BE(stsd.data+4))throw Error();
      for(const entry of descriptions){
        if(!["avc1","avc3"].includes(entry.kind)||entry.data+78>entry.end)throw Error();
        const avc=one(boxes(entry.data+78,entry.end),"avcC",7);
        if(file[avc.data]!==1)throw Error();
      }
      const trackDuration=offset===tk.data?file.readUInt32BE(tk.data+20):Number(file.readBigUInt64BE(tk.data+28));
      for(const ticks of [duration,trackDuration]){
        const error=videoProblem(file.length,ticks/scale,rotated?h:w,rotated?w:h);
        if(error)return error;
      }
    }
    if(!found)throw Error();
  }catch{return videoFormatMessage;}
}
