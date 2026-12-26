import test from "node:test";
import assert from "node:assert/strict";
import {randomBytes,randomUUID} from "node:crypto";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {PGlite} from "@electric-sql/pglite";
import {draftStore} from "../../lib/drops/studio-db";
import {rejectUpload,uploadLimitMB} from "../../lib/drops/upload-limit";
import {empty} from "../../lib/drops/setup";
import {access,issue} from "../../lib/simulation/access";
import {canSetUp,hostedDraftRequest} from "../../lib/simulation/setup-access";

test("[#441 RD-01] S-3 X-7 staging requires the Studio session, staging project and same-origin writes",()=>{
  const host="staging-studio.hellodrop.ai", ref="a".repeat(20);
  const generate=()=>randomBytes(32).toString("hex");
  const env={HD_STUDIO_SETUP:"1",HELLODROP_ENV:"staging",HELLODROP_STAGING:"1",HELLODROP_ALLOW_SMS:"false",
    VERCEL_ENV:"preview",VERCEL_PROJECT_ID:"test",HD_STUDIO_PROJECT_ID:"test",LIVE_PAYMENTS:"off",
    HD_PILOT:"1",HD_PILOT_SERVER:generate(),HD_REHEARSAL_KEY:generate(),HD_ACCESS_DIGESTS:[generate(),generate(),generate()].join("."),
    HELLODROP_PRODUCTION_SUPABASE_REF:"production",HELLODROP_STAGING_SUPABASE_REF:ref,
    NEXT_PUBLIC_SUPABASE_URL:"https://"+ref+".supabase.co",NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:generate(),
    HD_STUDIO_REF:ref,HD_STUDIO_POOL:"aws-0-us-west-2.pooler.supabase.com",HD_STUDIO_PASSWORD:generate()};
  assert.equal(hostedDraftRequest({...env,LIVE_PAYMENTS:undefined},host,"GET",null),true);
  const hosted=hostedDraftRequest(env,host,"PUT","https://"+host);
  const mb=1024*1024;
  assert.equal(uploadLimitMB(hosted),4);
  assert.equal(rejectUpload(4*mb,hosted),undefined);
  assert.equal(rejectUpload(4*mb+1,hosted)?.status,413);
  assert.equal(rejectUpload(0,hosted)?.status,413);
  assert.equal(uploadLimitMB(false),12);
  assert.equal(rejectUpload(12*mb,false),undefined);
  assert.equal(rejectUpload(12*mb+1,false)?.status,413);
  const gate=access(host,env);
  assert.ok(typeof gate==="object");
  assert.equal(canSetUp(env,host,()=>issue(gate,"studio")),true);
  assert.equal(canSetUp(env,host,()=>undefined),false);
  for(const method of ["POST","PUT"]){
    assert.equal(hostedDraftRequest(env,host,method,"https://"+host),true);
    for(const o of [null,"https://example.org","http://"+host])assert.equal(hostedDraftRequest(env,host,method,o),false);
  }
  for(const change of [{HD_STUDIO_SETUP:"0"},{VERCEL_ENV:"production"},{VERCEL_PROJECT_ID:"other"},
    {HD_STUDIO_POOL:"wrong.example"},{HD_STUDIO_PASSWORD:""},{HD_LOOPBACK_TEST:"1"},{HD_STUDIO_REF:"b".repeat(20)},
    {HELLODROP_PRODUCTION_SUPABASE_REF:ref},{LIVE_PAYMENTS:"on"},{LIVE_PAYMENTS:"owner_only"},{LIVE_PAYMENTS:"invalid"},{HELLODROP_ALLOW_SMS:"true"}]){
    assert.equal(hostedDraftRequest({...env,...change},host,"GET",null),false);
  }
  for(const other of ["staging-site.hellodrop.ai","studio.hellodrop.ai","127.0.0.1:3000"])
    assert.equal(hostedDraftRequest(env,other,"GET",null),false);
});

test("[#441 RD-02] R-20 S-3 restricted Studio revisions and media survive a fresh database process",async()=>{
  const path=mkdtempSync(join(tmpdir(),"studio-"));
  const migration=(name:string)=>readFileSync("db/slice1/"+name+".sql","utf8");
  const up=migration("001_studio.up")+migration("002_staging.up");
  const down=migration("002_staging.down")+migration("001_studio.down");
  let db=new PGlite(path);
  try {
    await db.exec("CREATE ROLE service_role; CREATE ROLE anon; CREATE ROLE authenticated;");
    await db.exec(readFileSync("db/staging/399_pilot.sql","utf8"));
    await db.exec("INSERT INTO public.hd_pilot_runs VALUES (1,repeat('0',64),10,'{}')");
    // Simulate permissive project defaults, including grants on future views.
    await db.exec(`
      ALTER DEFAULT PRIVILEGES GRANT ALL ON TABLES TO PUBLIC,anon,authenticated,service_role;
      ALTER DEFAULT PRIVILEGES GRANT EXECUTE ON FUNCTIONS TO PUBLIC,anon,authenticated,service_role;
    `);
    await db.exec(up);
    await db.exec(down);
    await db.exec(up);
    assert.deepEqual((await db.query("SELECT revision FROM public.hd_pilot_runs")).rows,[{revision:10}]);
    // Inspect object ACLs directly. A lack of schema USAGE can mask stray grants.
    const leaked=await db.query(`
      WITH objects AS (
        SELECT relname AS name, relowner AS owner, coalesce(relacl,acldefault('r',relowner)) AS acl
          FROM pg_class WHERE relnamespace='hd_studio'::regnamespace AND relkind IN ('r','v')
        UNION ALL
        SELECT proname, proowner, coalesce(proacl,acldefault('f',proowner))
          FROM pg_proc WHERE pronamespace='hd_studio'::regnamespace
      )
      SELECT name, grantee, privilege_type FROM objects CROSS JOIN LATERAL aclexplode(acl)
      WHERE grantee NOT IN (owner,'hd_studio_app'::regrole::oid)
    `);
    assert.deepEqual(leaked.rows,[]);
    for(const role of ["anon","authenticated","service_role"]){
      await db.exec("SET ROLE "+role);
      await assert.rejects(db.query("SELECT * FROM hd_studio.media"),/permission denied/);
      await db.exec("RESET ROLE");
    }
    const reopen=async()=>{
      await db.exec("SET ROLE hd_studio_app");
      return draftStore(db,"00000000-0000-4000-8000-000000000441");
    };
    const store=await reopen();
    await assert.rejects(db.query("SELECT * FROM public.hd_pilot_runs"),/permission denied/);
    await assert.rejects(db.query("DELETE FROM hd_studio.drop_draft"),/permission denied/);
    await assert.rejects(db.query("SELECT hd_studio.confirm_draft(null,null,null,null)"),/permission denied/);
    const photo=Uint8Array.of(255,216,255), movie=Uint8Array.of(0,0,0,20,102,116,121,112);
    const poster=await store.upload("image/jpeg",photo),video=await store.upload("video/mp4",movie);
    const saved=await store.save({id:randomUUID(),revision:0,draft:{...empty,poster,video}});
    await store.close();
    db=new PGlite(path);
    const next=await reopen();
    assert.deepEqual(await next.read(saved.id),saved);
    assert.equal((await next.list()).length,1);
    assert.deepEqual((await next.media(poster))?.bytes,photo);
    assert.deepEqual((await next.media(video))?.bytes,movie);
    await assert.rejects(next.save({...saved,revision:0}),/This Drop changed/);
    await db.exec("RESET ROLE");
    await assert.rejects(db.exec(down),/would discard/);
  }finally{await db.close();rmSync(path,{recursive:true,force:true});}
});
