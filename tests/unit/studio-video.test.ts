import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {PGlite} from "@electric-sql/pglite";
import {draftStore} from "../../lib/drops/studio-db";
import {mp4Problem} from "../../lib/drops/video-metadata";
import {videoFormatMessage,videoProblem} from "../../lib/drops/upload-limit";
import {serveMedia} from "../../lib/drops/serve-media";
import {scope,migration} from "../connected-fixture";

const clip=readFileSync("public/feed-preview/biryani.mp4");
function padded(){
  const file=Buffer.alloc(8_000_000);
  clip.copy(file);
  file.writeUInt32BE(file.length-clip.length,clip.length);
  file.write("free",clip.length+4);
  return file;
}
test("[#533 RD-01] K-7 K-9 T-62 inspect the container, track and visible dimensions on the server",()=>{
  const change=(box:string,offset:number,value:number)=>{
    const file=Buffer.from(clip);
    const at=box==="avc1"?file.indexOf(box,file.indexOf("stsd")):file.indexOf(box);
    assert.ok(at>0);
    file.writeUInt32BE(value,at+offset);
    return mp4Problem(file);
  };
  assert.equal(mp4Problem(clip),undefined);
  assert.equal(mp4Problem(padded()),undefined);
  assert.equal(mp4Problem(clip.subarray(0,32)),videoFormatMessage);
  assert.equal(change("moov",-4,0xffffffff),videoFormatMessage);
  assert.equal(change("avc1",0,Buffer.from("hvc1").readUInt32BE()),videoFormatMessage);
  assert.equal(change("tkhd",80,1500*65536),"Turn your phone upright and film again.");
  const scale=clip.readUInt32BE(clip.indexOf("mvhd")+16);
  assert.equal(change("mvhd",20,20*scale+1),undefined);
  assert.equal(change("mvhd",20,Math.floor(20.5*scale)),undefined);
  assert.equal(change("mvhd",20,Math.floor(20.5*scale)+1),"Video is too long. Use 20 seconds or less.");
  assert.equal(change("tkhd",24,6*scale-1),"Video is too short. Use at least 6 seconds.");
});

test("[#528 RD-03] browser metadata tolerance and human-readable format guidance",()=>{
  assert.equal(videoProblem(1000,20.5,720,1280),undefined);
  assert.equal(videoProblem(1000,20.51,720,1280),"Video is too long. Use 20 seconds or less.");
  assert.equal(videoFormatMessage,"This video format won\'t play on every phone. Export it as MP4 (H.264) and try again.");
});

test("[#533 RD-02] S-3 K-7 T-33 018 single-use upload, expiry, old files, ACLs and rollback",async()=>{
  const db=new PGlite();
  const apply=(direction:string)=>db.exec("BEGIN;"+migration("018_studio_video."+direction)+"\nCOMMIT;");
  try{
    await db.exec("CREATE ROLE service_role; CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE hd_run_app;");
    await db.exec(migration("001_studio.up")+migration("002_staging.up"));
    const store=draftStore(db,scope);
    const old=await store.upload("video/mp4",clip);
    const file=padded();
    await assert.rejects(store.startVideo(file.subarray(0,4000000)),/video_prefix/);
    await apply("up");
    await apply("down");
    await apply("up");
    for(const role of ["anon","authenticated","service_role","hd_run_app"]){
      await db.exec("SET ROLE "+role);
      await assert.rejects(db.query("SELECT * FROM hd_studio.video_prefix"),/permission denied/);
      await db.exec("RESET ROLE");
    }
    await db.exec("SET ROLE hd_studio_app");
    assert.deepEqual(Buffer.from((await store.media(old))!.bytes),clip);
    const first=file.subarray(0,4000000);
    const expires=await store.startVideo(first);
    assert.equal(await store.media(expires),undefined);
    await db.exec("RESET ROLE; UPDATE hd_studio.video_prefix SET expires=clock_timestamp(); SET ROLE hd_studio_app");
    assert.equal(await store.takeVideo(expires),undefined);
    const current=await store.startVideo(first);
    const prefix=await store.takeVideo(current);
    assert.ok(prefix);
    assert.equal(await store.takeVideo(current),undefined);
    await assert.rejects(store.upload("image/jpeg",file),/media_bytes_check/);
    const id=await store.upload("video/mp4",Buffer.concat([prefix,file.subarray(4000000)]));
    assert.equal(await store.mediaType(id),"video/mp4");
    await db.exec("RESET ROLE");
    await assert.rejects(apply("down"),/media_bytes_check/);
    await db.exec("ROLLBACK");
    assert.deepEqual(Buffer.from((await store.media(id))!.bytes),file);
  }finally{await db.close();}
});

test("[#533 RD-03] K-7 T-7 full, open-ended, probe and suffix video responses are byte-exact",async()=>{
  const bytes=padded();
  for(const [range,start,end] of [["",0,8000000],["bytes=0-1",0,2],["bytes=3999999-",3999999,8000000],
    ["bytes=-128",7999872,8000000],["bytes=65530-65550",65530,65551]] as const){
    const response=serveMedia(new Request("https://example.test",{headers:range?{range}:{}}),{bytes,mime:"video/mp4"});
    assert.equal(response.status,range?206:200);
    assert.equal(response.headers.get("Content-Length"),String(end-start));
    if(range)assert.equal(response.headers.get("Content-Range"),"bytes "+start+"-"+(end-1)+"/8000000");
    assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes.subarray(start,end));
  }
});
