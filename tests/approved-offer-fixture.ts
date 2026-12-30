import {draftStore} from "../lib/drops/studio-db";
import {randomUUID} from "node:crypto";
import type {PGlite} from "@electric-sql/pglite";
import {migration,scope,seed} from "./connected-fixture";
import {earlierTray} from "./next-test-fixture";

export async function differentOffer(db:PGlite,date:string,card=false,extra:Partial<import("../lib/drops/setup").Draft>={}){
  const id=await seed(db,date,"32","current","Game Day · Feeds 4",true);
  const prior=await earlierTray(db,id);
  await prior.upgrade("up");
  const install=(direction:string)=>db.exec("BEGIN;"+migration("008_studio_offer."+direction)+"\nCOMMIT;");
  await db.exec("BEGIN;"+migration("007_occasion_pickup.up")+"\nCOMMIT;");
  await install("up");
  if(card)await db.exec("BEGIN;"+migration("009_studio_card.up")+"\nCOMMIT;");
  const store=draftStore(db,scope,true);
  const draft:import("../lib/drops/setup").Draft={...(await store.read(id))!.draft,restaurant:"Cedar Test Kitchen",name:"Garden Taco Box",price:"27",mode:"added",tax:"8.25",
    contents:"Eight garden tacos",contains:["Wheat"],stock:"13",unit:"box",plural:"boxes",limit:"2",
    city:"Frisco",address:"87 Example Street",start:"18:30",end:"20:30",cutoff:date+"T15:30",...extra};
  await db.exec("SET ROLE hd_studio_app");
  await store.save({id,revision:2,draft});
  await db.exec("RESET ROLE");
  const founder=randomUUID();
  const {hash,cutoff}=(await db.query<{hash:string;cutoff:Date}>(
    "select encode(sha256(convert_to(terms::text,'UTF8')),'hex') as hash,hd_studio.offer_cutoff(terms) cutoff from hd_studio.drop_version where drop_id=$1 and revision=3",[id])).rows[0];
  const open=(digest=hash,actor=founder,revision=3,previous=prior.old)=>db.query(
    "SELECT hd_studio."+(card?"open_card":"open_offer")+"($1,$2,$3,$4,$5,$6,$7,$8)",[previous,id,revision,scope,hash,actor,digest,cutoff]);
  return {install,id,draft,open,prior,store};
}
