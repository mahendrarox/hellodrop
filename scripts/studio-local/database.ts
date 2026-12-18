import {readFileSync} from "node:fs";
import {PGlite} from "@electric-sql/pglite";

// Used only in the isolated rehearsal server and restart test.
export async function openRehearsal(dir?:string){
  const db=new PGlite(dir);
  const q=<T>(sql:string,p:unknown[]=[])=>db.query<T>(sql,p);
  if(!(await q<{exists:boolean}>("select to_regnamespace('hd_inventory') is not null as exists")).rows[0].exists){
    const files=["001_inventory","002_claim_ledger","003_private_pass","004_cashier","005_creator_pilot","006_settlement","007_studio"];
    await db.exec("begin;create role anon;create role authenticated;create role service_role bypassrls;"+
      files.map(file=>readFileSync("db/candidates/"+file+".sql","utf8")).join("\n")+`
      insert into hd_inventory.areas(slug,name,time_zone) values('prosper','Prosper','America/Chicago');
      insert into hd_inventory.cuisines(slug,label) values('indian','Indian');
      insert into hd_inventory.restaurants(area_id,cuisine_id,slug,name,address,status,terms_accepted_at)
      select a.id,c.id,'saffron-table','Saffron Table','Synthetic pickup location','active',now()
       from hd_inventory.areas a cross join hd_inventory.cuisines c;
      commit;`);
  }
  const seller=(await q<{id:string}>("select id from hd_inventory.restaurants where slug='saffron-table'")).rows[0].id;
  return {db,q,seller};
}
