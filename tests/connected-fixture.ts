import {PGlite} from "@electric-sql/pglite";
import {randomUUID} from "node:crypto";
import {readFileSync} from "node:fs";
import {empty} from "../lib/drops/setup";

export const migration=(name:string)=>readFileSync("db/slice1/"+name+".sql","utf8");
export const scope="00000000-0000-4000-8000-000000000441";
export async function seed(db:PGlite,date="2099-07-04",price="32",schema:"current"|"004"="current",occasion?:string,withVideo=false){
  await db.exec("CREATE ROLE service_role; CREATE ROLE anon; CREATE ROLE authenticated;");
  for(const n of ["001_studio.up","002_staging.up","004_test_run.up"])await db.exec("BEGIN;"+migration(n)+"\nCOMMIT;");
  if(schema==="current")await db.exec("BEGIN;"+migration("005_test_video.up")+"\nCOMMIT;");
  const id=randomUUID(),poster=randomUUID();
  const video=schema==="004"||withVideo?randomUUID():"";
  if(video)await db.query("INSERT INTO hd_studio.media VALUES ($1,'video/mp4',$2)",[video,withVideo?readFileSync("public/feed-preview/biryani.mp4"):Buffer.from("original")]);
  await db.query("INSERT INTO hd_studio.media VALUES ($1,'image/webp',$2)",[poster,readFileSync("public/feed-preview/biryani.webp")]);
  const draft={...empty,...(occasion?{occasion}:{}),video,restaurant:"Saffron Table",name:"Biryani Test Tray",poster,contents:"Chicken biryani\nCucumber raita",contains:["Milk"],feeds:"4",
    price,stock:"20",unit:"tray",plural:"trays",limit:"2",tax:"8.25",mode:"included",commission:"15",
    address:"123 Sample Way",city:"Prosper",phone:"2145550100",date,start:"18:00",end:"20:00",
    prep:"60",cutoff:date+"T16:00",opens:withVideo?"2022-01-01T09:00":"2020-01-01T09:00"};
  for(const rev of [0,1])await db.query("SELECT hd_studio.save_draft($1,$2,$3,$4)",[scope,id,rev,JSON.stringify(draft)]);
  return id;
}
export async function approve(db:PGlite,id:string,override:Partial<{owner:string;target:string;version:number;hash:string;until:Date;founder:string}>={}){
  // Synthetic test fixture only. Operators supply independently recorded values.
  const [row]=(await db.query<{hash:string;until:Date}>(`SELECT encode(sha256(convert_to(terms::text,'UTF8')),'hex') AS hash,
    (terms->>'cutoff')::timestamp AT TIME ZONE 'America/Chicago' AS until
    FROM hd_studio.drop_version WHERE drop_id=$1 AND revision=$2`,[id,override.version??2])).rows;
  const {owner,target,version,hash,until,founder}={owner:scope,target:id,version:2,...row,founder:randomUUID(),...override};
  await db.query("SELECT hd_studio.activate_test($1,$2,$3,$4,$5,$6,$7)",[owner,target,version,hash,until,scope,founder]);
}
