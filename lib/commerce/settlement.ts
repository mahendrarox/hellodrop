// Private local worker. Supply the authenticated staff session from server context.
// No Stripe SDK, credentials, network transports or public routes.
type Query=<T>(sql:string,params:unknown[])=>Promise<{rows:T[]}>;
type State="pending"|"sending"|"failed"|"completed";
type Instruction={id:string;attempt:string;net:number;restaurant_id:string};
export type Transfer={key:string;restaurant:string;amount:number;currency:"usd"};
export type Receipt=Transfer&{ref:string;status:"completed"|"failed"|"pending"};
export type Simulator={
  // null MUST mean definitive absence. Unavailable/ambiguous lookup throws.
  lookup:(key:string)=>Promise<Receipt|null>;
  create:(request:Transfer)=>Promise<Receipt>;
};
export type Report=Omit<Instruction,"attempt">&{
  run_id:string;restaurant:string;item:string;pickup:string;rate:number;state:State;matched:boolean;
  projected:number;current_creator:number;live_gross:number;gross:number;refunds:number;commission:number;protection:number;chargebacks:number;processing:number;
  creator_fees:number;other_cost:number;adjustments:number;contribution:number;attempts:number;
  transfer_ref:string|null;gaps:number;later_refunds:number;later_disputes:number;recoverable:number;
  debits:{run:string;amount:number}[];
  summary:{paid_at:string[]|null;sold_out_seconds:number|null;claims:number;units:number;buyers:number;new_buyers:number;creator_claims:number;pickups:number;incidents:number};
};
export function finance(query:Query,session:string){
  return {
    async list(state:State|null=null,run:string|null=null){
      return (await query<{data:Report}>("select hd_inventory.finance_report($1,$2,$3) data",[session,state,run])).rows.map(x=>x.data);
    },
    async pause(scope:"run"|"global"|"area",target:string|null,on:boolean){
      await query("select hd_inventory.set_pause($1,$2,$3,$4)",[session,scope,target,on]);
    },
    async settle(run:string,provider:Simulator){
      const s=(await query<Instruction>("select * from hd_inventory.prepare_settlement($1,$2)",[session,run])).rows[0];
      if(!s?.id)return "unchanged";
      const finish=async(result:string,ref:string|null=null)=>(await query<{state:string}>(
        "select hd_inventory.finish_settlement($1,$2,$3,$4,$5,$6) state",
        [s.id,s.attempt,result,ref,s.net,s.restaurant_id])).rows[0].state;
      const request:Transfer={key:s.id,restaurant:s.restaurant_id,amount:s.net,currency:"usd"};
      let receipt:Receipt|null;
      try{
        receipt=s.net===0?null:await provider.lookup(s.id);
        if(receipt===null){
          const allowed=(await query<{ok:boolean}>("select hd_inventory.allow_transfer($1,$2) ok",[s.id,s.attempt])).rows[0].ok;
          if(!allowed)return finish("failed");
          if(s.net===0)return finish("completed");
          receipt=await provider.create(request);
        }
      }catch{return finish("unknown")}
      if(!receipt||receipt.key!==s.id||receipt.amount!==s.net||receipt.restaurant!==s.restaurant_id||receipt.currency!=="usd")
        return finish("unknown");
      return finish(receipt.status,receipt.ref);
    }
  };
}

export type Orphan={payment_ref:string;amount_cents:number};
// Invoke per run every 15 minutes with a complete, run-scoped test snapshot.
// The snapshot following a refund, never the dispatch, clears the mismatch.
export async function reconcileRun(query:Query,run:string,snapshot:()=>Promise<unknown[]>,
  refund?:(order:Orphan,key:string)=>Promise<void>){
  await query(`insert into hd_inventory.finance_jobs(run_id,started_at) values($1,clock_timestamp())
    on conflict(run_id) do update set started_at=excluded.started_at`,[run]);
  try{
    await query("select hd_inventory.finalize_count($1)",[run]);
    await query("select hd_inventory.close_run($1)",[run]);
    const compare=async()=>(await query<{ok:boolean}>("select hd_inventory.reconcile_money($1,$2) ok",
      [run,JSON.stringify(await snapshot())])).rows[0].ok;
    let ok=await compare();
    if(!ok&&refund){
      const due=(await query<Orphan>(`select u.payment_ref,u.amount_cents from hd_inventory.unmatched_refunds u
        join hd_inventory.reconciliation_gaps g using(run_id,payment_ref)
        where u.run_id=$1 and u.refund_ref is null and g.cleared_at is null and g.reason='orphan_refund_due'
          and g.amount_cents=u.amount_cents and not exists(select from hd_inventory.claims c where c.payment_ref=u.payment_ref)
          and not exists(select from hd_inventory.late_paid_review l where l.payment_ref=u.payment_ref)`,[run])).rows;
      for(const order of due)await refund(order,"orphan:"+order.payment_ref);
      if(due.length)ok=await compare();
    }
    await query("update hd_inventory.finance_jobs set ok_at=clock_timestamp(),lease_until=null where run_id=$1",[run]);
    return ok;
  }catch(err){
    await query(`with failed as (update hd_inventory.finance_jobs set failed_at=clock_timestamp()
      where run_id=$1 returning run_id,failed_at)
      select hd_inventory.alert_finance(run_id,'job_failed',run_id::text||failed_at::text) from failed`,[run]);
    await query("update hd_inventory.settlements set matched=false where run_id=$1 and state<>'completed'",[run]);
    throw err;
  }
}
type Notice={id:string;topic:string;channel:"email"|"sms";recipient:"admin"|"restaurant";run_id:string;payload:Record<string,unknown>};
export async function monitor(query:Query,simulate:(n:Notice)=>Promise<void>){
  await query("select hd_inventory.watch_finance()",[]);
  const notices=(await query<Notice>(`select id,topic,channel,recipient,run_id,payload from hd_inventory.finance_outbox
    where simulated_at is null order by queued_at,id`,[])).rows;
  // A simulator can use id as the deduplication key. Failed messages stay queued.
  for(const n of notices){
    try{await simulate(n)}catch{continue}
    await query("update hd_inventory.finance_outbox set simulated_at=clock_timestamp() where id=$1",[n.id]);
  }
}

// Local scheduler entry point. No processes start on import. Only an injected
// test provider and an in-memory recipient can receive work in the demo.
export async function financeTick(query:Query,snapshot:(run:string)=>Promise<unknown[]>,
    simulate:(n:Notice)=>Promise<void>,refund?:(order:Orphan,key:string)=>Promise<void>){
  const jobs=await query<{id:string}>("select hd_inventory.finance_tick() id",[]);
  const failures:string[]=[];
  for(const {id} of jobs.rows){
    try{await reconcileRun(query,id,()=>snapshot(id),refund)}
    catch{failures.push(id)}
  }
  await monitor(query,simulate);
  return failures;
}
