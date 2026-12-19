// Offline test-provider adapter. Deliberately no credentials, network transport
// or transfer destination. SQL receives scoped admin and worker connections.
import {assertStartupSafety, type EnvLike} from "../env/guards";
import {readLaunchSettings} from "../env/launch-settings";
import type {SqlCandidateConnection} from "./sql-checkout-store-candidate";

export type TestPaymentRow={
  session:string;intent:string;currency:"usd";amount:number;refunded:number;
  chargeback:number;processing:number;
};
export type ExportSnapshot={run:string;complete:true;livemode:false;payments:TestPaymentRow[]};
export function testOperations(worker:SqlCandidateConnection,admin:SqlCandidateConnection){
  const one=async(db:SqlCandidateConnection,sql:string,...args:unknown[]) =>
    (await db.query(sql,args)).rows[0]?.value;
  return {
    importSnapshot:(report:ExportSnapshot)=>one(worker,"select hd_inventory.import_test_export($1,$2::jsonb) value",report.run,JSON.stringify(report)),
    checkRun:(run:string)=>one(admin,"select hd_inventory.admin_test_reconcile($1) value",run),
    prepare:(run:string)=>one(worker,"select hd_inventory.prepare_test_settlement($1) value",run),
    start:(run:string)=>one(admin,"select hd_inventory.admin_start_test_settlement($1) value",run),
    simulate:(id:string,fail=false)=>one(worker,"select hd_inventory.simulate_test_transfer($1,$2) value",id,fail),
    reconcile:(id:string)=>one(worker,"select hd_inventory.reconcile_test_transfer($1) value",id),
    pause:(scope:"global"|"area"|"run",target:string|null,stop:boolean)=>one(admin,"select hd_inventory.admin_test_pause($1,$2,$3)",scope,target,stop),
    async statements(filter:string|null=null){
      const result=await admin.query("select hd_inventory.admin_test_statements($1) value",[filter]);
      return result.rows.map(r=>r.value);
    },
    monitor:()=>one(worker,"select hd_inventory.monitor_test_ops() value"),
    job:(name:string,due:string,status:"failed"|"ok"|"scheduled")=>one(worker,"select hd_inventory.test_job_result($1,$2,$3)",name,due,status)
  };
}

// Compare deployment metadata supplied by a future trusted verifier. Only
// synthetic identifiers in tests. Never retrieve or print real key material.
type Identities={database:string;paymentAccount:string;smsAccount:string};
export function checkTestIsolation(env:EnvLike,stage:Identities,production:Identities){
  const safety=assertStartupSafety(env);
  if(safety.environment!=="staging"||safety.smsLive||env.LIVE_PAYMENTS!=="off"||
    safety.supabaseRef!==stage.database||production.database!==env.HELLODROP_PRODUCTION_SUPABASE_REF||
    env.HELLODROP_STAGING_SUPABASE_REF!==stage.database||
    env.NEXT_PUBLIC_SUPABASE_URL!=="https://"+stage.database+".supabase.co"||
    (["database","paymentAccount","smsAccount"] as const).some(k=>
      !stage[k]?.trim()||!production[k]?.trim()||stage[k].trim()===production[k].trim()))
    throw new Error("Staging isolation or disabled services unproven");
  return {testOnly:true,ownerGatesVerified:false} as const;
}

// Decision model for a future authenticated hidden-run adapter. No caller can
// use this function to enable checkout. It returns only a display decision.
export function ownerTestVisibility(env:EnvLike,access:{
  hidden:boolean;directLink:boolean;verifiedPhone:string|null;allowed:ReadonlySet<string>;
}){
  const launch=readLaunchSettings(env);
  return !launch.claimsPaused&&launch.livePayments==="owner_only"&&access.hidden&&access.directLink&&
    !!access.verifiedPhone&&access.allowed.has(access.verifiedPhone)?"owner_test":"Back soon";
}
