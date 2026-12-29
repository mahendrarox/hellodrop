import {PGlite} from "@electric-sql/pglite";
import {randomUUID} from "node:crypto";
import {scope,migration} from "./connected-fixture";
import {pickupCodeFor} from "../lib/pilot/pickup-code";

// Reproduce an earlier, already completed pickup in a disposable database.
// Its identity, buyer, order and codes never come from a hosted environment.
export async function earlierTray(db:PGlite,target:string,prior:{occasion?:string;contains?:string[]}={}){
  const old=randomUUID(),founder=randomUUID();
  const orders=[true,false].map((used,index)=>({
    id:randomUUID(),buyer:"older",phone:"2025550100",units:1,
    paid:Date.parse("2021-01-01T21:00Z"),expires:Date.parse("2021-01-01T21:05Z")+index,
    code:randomUUID(),pickupCode:pickupCodeFor(index,true),
    ...(used?{used:Date.parse("2021-01-02T00:30Z")}:{})
  })).reverse();
  orders[1].expires+=100;
  const {terms}=(await db.query<{terms:Record<string,unknown>}>(
    "select terms from hd_studio.drop_version where drop_id=$1 and revision=2",[target])).rows[0];
  await db.query("select hd_studio.save_draft($1,$2,0,$3)",[scope,old,JSON.stringify({
    ...terms,...prior,date:"2021-01-01",opens:"2020-12-30T12:00",cutoff:"2021-01-01T16:00"})]);
  await db.query("insert into hd_studio.restaurant_confirmation values ($1,1,$2,'2020-12-30T17:00Z')",[old,scope]);
  await db.query(`insert into hd_studio.test_run(drop_id,revision,terms_digest,cutoff,founder,approved_at,state)
    select drop_id,revision,encode(sha256(convert_to(terms::text,'UTF8')),'hex'),
    '2021-01-01T22:00Z',$2,'2020-12-30T17:01Z',$3 from hd_studio.drop_version where drop_id=$1`,
    [old,founder,JSON.stringify({orders})]);
  const upgrade=(direction:string)=>db.exec("BEGIN;"+migration("006_next_test."+direction)+"\nCOMMIT;");
  const next=(badHash=false,principal=founder)=>db.query(`select hd_studio.next_test($1,1,drop_id,revision,
    case when $3 then 'bad' else encode(sha256(convert_to(terms::text,'UTF8')),'hex') end,
    (terms->>'cutoff')::timestamp AT TIME ZONE 'America/Chicago',$4,$5)
    from hd_studio.drop_version where drop_id=$2 and revision=2`,[old,target,badHash,scope,principal]);
  return {old,orders,upgrade,next};
}
