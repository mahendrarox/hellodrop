import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {test} from "node:test";
import {PGlite} from "@electric-sql/pglite";
import {migration,seed} from "../connected-fixture";
import {earlierTray} from "../next-test-fixture";

const install=(db:PGlite,direction:"up"|"down")=>
  db.exec("BEGIN;"+migration("007_occasion_pickup."+direction)+"\nCOMMIT;");
const rows=(db:PGlite)=>db.query<{drop_id:string;singleton:boolean}>("select * from hd_studio.test_run order by drop_id").then(r=>r.rows);
const definitions=(db:PGlite)=>db.query(`select proname,prosrc,prosecdef,proconfig,proacl from pg_proc
  where pronamespace='hd_studio'::regnamespace and proname in ('next_test','save_test') order by proname`).then(r=>r.rows);

test("[#469 RD-01] R-1 R-20 D-54 S-3 T-73 new Occasion needs the exact new approval and preserves the prior tray",async()=>{
  const db=new PGlite();
  try{
    const occasion="Sankranti Weekend · Feeds 4";
    const id=await seed(db,"2099-01-17","32","current",occasion,true);
    const {upgrade,next,old}=await earlierTray(db,id,{occasion:"Game Day · Feeds 4"});
    await upgrade("up");
    const before=await rows(db),original=await definitions(db);
    await assert.rejects(next(),/Different contract/);
    await install(db,"up");await install(db,"down");
    assert.deepEqual(await definitions(db),original);
    assert.deepEqual(await rows(db),before);
    await assert.rejects(next(),/Different contract/);
    await install(db,"up");
    await assert.rejects(next(true),/Approval mismatch/);
    assert.deepEqual(await rows(db),before);
    await db.exec("SET ROLE hd_run_app");
    await assert.rejects(next(),/permission denied/);
    await db.exec("RESET ROLE");
    await next();
    const after=await rows(db);
    assert.equal(after.length,2);
    assert.deepEqual(after.find(r=>r.drop_id===old),{...before[0],singleton:false});
    const tray=await db.query("select terms->>'occasion' as occasion,is_current from hd_studio.test_snapshot($1,2)",[id]);
    assert.deepEqual(tray.rows,[{occasion,is_current:true}]);
    await install(db,"down");
    assert.deepEqual(await rows(db),after);
    assert.deepEqual(await definitions(db),original);
  }finally{await db.close();}
});

test("[#469 RD-01] R-20 S-3 T-73 changing the Occasion cannot hide a changed allergen",async()=>{
  const db=new PGlite();
  try{
    const id=await seed(db,"2099-07-04","32","current","Game Day · Feeds 4",true);
    const {upgrade,next}=await earlierTray(db,id,{occasion:"Family Feast",contains:["Milk","Wheat"]});
    await upgrade("up");await install(db,"up");
    const before=await rows(db);
    await assert.rejects(next(),/Different contract/);
    assert.deepEqual(await rows(db),before);
  }finally{await db.close();}
});

test("[#469 RD-02] X-1 X-8 C-6 C-11 T-33 T-73 duplicate IDs and copies without pickup marks cannot advance either save mode",async()=>{
  const db=new PGlite();
  try{
    const id=await seed(db,"2099-07-04","32","current",undefined,true);
    const {upgrade,next,orders}=await earlierTray(db,id);
    await upgrade("up");await install(db,"up");await next();
    await db.exec("SET ROLE hd_run_app");
    const save=async(generation:number,items:unknown[],purchase:boolean)=>
      (await db.query<{ok:boolean}>("select hd_studio.save_test($1,2,$2,$3::jsonb,$4::text::boolean) as ok",
        [id,generation,JSON.stringify({orders:items}),String(purchase)])).rows[0].ok;
    const snapshot=()=>db.query("select state,generation from hd_studio.test_snapshot($1,2)",[id]).then(r=>r.rows);
    const sale={id:randomUUID(),buyer:"one",units:1,paid:10,code:randomUUID(),pickupCode:"4629"};
    const picked={...sale,used:20};
    const empty=await snapshot();
    assert.equal(await save(0,[{...sale,id:undefined}],true),false);
    assert.equal(await save(0,[{...sale,id:" "}],true),false);
    assert.equal(await save(0,[sale,sale],true),false);
    assert.equal(await save(0,[sale,{...sale,buyer:"other",code:randomUUID()}],true),false);
    assert.equal(await save(0,[{...sale,id:orders[0].id}],true),false);
    assert.deepEqual(await snapshot(),empty);
    assert.equal(await save(0,[sale],true),true);
    const original=await snapshot();
    assert.equal(await save(1,[picked,{...sale,id:randomUUID()}],true),false);
    assert.equal(await save(1,[picked,{...sale,id:randomUUID(),code:randomUUID()}],true),false);
    assert.equal(await save(1,[picked,{...sale,id:randomUUID(),pickupCode:"9513"}],true),false);
    assert.deepEqual(await snapshot(),original);
    assert.equal(await save(1,[picked],false),true);
    const before=await snapshot();
    for(const purchase of [false,true]){
      for(const copy of [[picked,sale],[sale,picked],[picked,picked],[sale],[],[{...picked,used:null}],
        [{...picked,used:30}],[picked,{...sale,id:randomUUID()}]]){
        assert.equal(await save(2,copy,purchase),false);
        assert.deepEqual(await snapshot(),before);
      }
    }
    assert.equal(await save(1,[picked],false),false);
    assert.equal(await save(2,[picked,{...sale,id:randomUUID(),code:randomUUID(),pickupCode:"9513"}],true),true);
  }finally{await db.close();}
});
