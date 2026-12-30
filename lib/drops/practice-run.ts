// Private server-side rehearsal on openStudio's disposable PGlite connection.
// No HTTP action, remote database, provider credentials or settlement transfers.
import type {PGlite} from "@electric-sql/pglite";
import {initial,run,day,type Batch,type Input,type Store} from "../pilot/run";
import {closeTime,instant,isDraft,issues,localTime,type Draft} from "./setup";
import {settlementTerms} from "./money-preview";
import {calculateDrop,providerDifference,quote,type Order} from "../money/calculator";

type State=Pick<Batch,"cancelled"|"orders"|"misses"|"audit"|"rehearsalReset">;
type Exercise={draft:Draft;batch:Batch;time:number;store:Store};
type ProviderRow={order:string;payment:number;refund:number;fee:number};
function requireState(ok:unknown):asserts ok{
  if(!ok)throw Error("Rehearsal state unavailable");
}
export function practiceRun(db:PGlite,scope:string,id:string,revision:number){
  const pin=[scope,id,revision],version=id+":"+revision;
  const selection=new Map<string,{id:string;until:number}>();
  // The same connection serializes approvals, edits, holds and handover.
  function transaction<T>(act:(session:Exercise)=>Promise<T>,clock:()=>number){
    return db.transaction(async tx=>{
      const time=clock();
      requireState(Number.isSafeInteger(time));
      const where="restaurant_id=$1 AND drop_id=$2 AND revision=$3";
      const current=(await tx.query<{draft:Draft;approved_at:Date}>(
        "SELECT draft,approved_at FROM hd_studio.current_offer WHERE restaurant_id=$1 AND id=$2 AND revision=$3 AND sent_at<=confirmed_at AND confirmed_at<=approved_at",pin)).rows[0];
      const recorded=(await tx.query<{approved:Draft;state:State}>(
        "SELECT approved,state FROM hd_studio.practice_runs WHERE "+where,pin)).rows[0];
      const d=recorded?.approved??current?.draft;
      requireState(isDraft(d)&&!issues(d,0).some(Boolean));
      if(!recorded){
        requireState(current&&current.approved_at.getTime()<=time&&current.approved_at.getTime()<closeTime(d)!);
        for(const key of ["poster","video"] as const){
          if(key==="video"&&!d.video)continue;
          const asset=(await tx.query<{mime:string}>("SELECT mime FROM hd_studio.media WHERE id=$1",[d[key]])).rows[0];
          requireState(asset&&(key==="video"?asset.mime==="video/mp4":asset.mime.startsWith("image/")));
        }
        await tx.query("INSERT INTO hd_studio.practice_runs VALUES($1,$2,$3,$4,$5)",
          [...pin,JSON.stringify(d),JSON.stringify({orders:[],audit:[],misses:[]})]);
      }
      const terms=settlementTerms(d),start=instant(d.date,d.start)!,end=instant(d.date,d.end)!;
      const batch:Batch={...initial(),...recorded?.state,version,opened:localTime(d.opens)!,quantity:Number(d.stock),
        paused:!current,pickupSlot:{start,end},leadMinutes:(start-closeTime(d)!)/60000,
        messageTerms:{restaurant:d.restaurant,name:d.name,...(d.format==="dine_in"?{dineIn:true}:{})},
        practice:{price:terms.price,tax:terms.tax,name:d.name,limit:Number(d.limit),seller:d.restaurant,
          address:d.address+", "+d.city,unit:d.unit,plural:d.plural,feeds:Number(d.feeds),contents:d.contents,
          contains:d.contains,poster:d.poster,video:d.video,occasion:d.occasion,...(d.format==="dine_in"?{dineIn:true as const}:{})}};
      const before=JSON.stringify(batch);
      const store:Store={load:async()=>({batch,revision}),save:async updated=>updated===batch};
      const result=await act({draft:d,batch,time,store});
      if(before!==JSON.stringify(batch)){
        const {orders,audit,misses,rehearsalReset,cancelled}=batch;
        const saved=await tx.query("UPDATE hd_studio.practice_runs SET state=$4 WHERE "+where+" RETURNING revision",
          [...pin,JSON.stringify({orders,audit,misses,rehearsalReset,cancelled})]);
        requireState(saved.rows.length===1);
      }
      return result;
    });
  }
  const common={studioRun:true,rehearsal:true,messagePreview:true};
  return {
    // Trusted synthetic actor identities only. No real customer numbers.
    buyer(buyer:string,input:Input,clock=Date.now){
      requireState(buyer&&["offer","hold","complete","reset"].includes(input.action));
      return transaction(async({store,time})=>run(store,{...common,role:"customer",buyer},input,()=>time),clock);
    },
    async lookup(code:string,clock=Date.now,method:"code"|"scan"="code"){
      const result=await transaction(async({store,time})=>run(store,{...common,role:"restaurant",buyer:""},
        {action:"check",method,code,simulatePickup:true},()=>time),clock);
      if("id" in result&&typeof result.id==="string"){
        const key=crypto.randomUUID();
        const now=clock();
        for(const [k,v] of selection)if(v.until<=now)selection.delete(k);
        selection.set(key,{id:result.id,until:now+120000});
        return {...result,selection:key};
      }
      return result;
    },
    handOver(key:string,clock=Date.now){
      const chosen=selection.get(key);
      selection.delete(key);
      return transaction(async({store,time})=>{
        requireState(chosen&&chosen.until>time);
        return run(store,{...common,role:"restaurant",buyer:"",handover:true},
          {action:"redeem",method:"code",id:chosen.id,simulatePickup:true},()=>time);
      },clock);
    },
    // Private operator test only. A real refund needs provider confirmation.
    simulateRefund(order:string,clock=Date.now){
      return transaction(async({batch,time})=>{
        const o=batch.orders.find(o=>o.id===order);
        requireState(o?.paid&&!o.used&&!o.refund&&!o.stripe&&time<batch.pickupSlot!.end);
        o.refund=time;
        batch.audit.push({action:"simulated-refund",role:"operator",version,quantity:o.units,at:time,order});
      },clock);
    },
    simulateCancellation(clock=Date.now){
      return transaction(async({batch,time})=>{
        requireState(!batch.cancelled&&time<batch.pickupSlot!.end&&!batch.orders.some(o=>o.stripe));
        batch.cancelled=time;
        let refunded=0,expired=0;
        for(const o of batch.orders){
          if(o.used||o.refund)continue;
          if(o.paid){o.refund=time;refunded+=o.units;}
          else if(o.expires>time){o.expires=time;expired+=o.units;}
          else continue;
          batch.audit.push({action:o.paid?"simulated-refund":"void-hold",role:"operator",version,quantity:o.units,at:time,order:o.id});
        }
        batch.audit.push({action:"cancel",role:"operator",version,quantity:batch.quantity,at:time});
        return {refunded,expired};
      },clock);
    },
    statement(exportRows:ProviderRow[],clock=Date.now){
      return transaction(async({draft,batch,time})=>{
        requireState(time>=batch.pickupSlot!.end+2*day);
        const paid=batch.orders.filter(o=>o.paid), terms=settlementTerms(draft);
        requireState(!batch.orders.some(o=>o.stripe||(!o.paid&&o.expires>time)));
        const evidence=new Map(exportRows.map(row=>[row.order,row]));
        requireState(evidence.size===exportRows.length&&paid.length===evidence.size);
        const observed={payments:0,refunds:0,stripe:0,dispute:0};
        const ledger=paid.map((o):Order=>{
          const row=evidence.get(o.id),expected=quote(terms.price,o.units,terms.tax);
          // Synthetic export only. Compute fees independently from the frozen
          // terms, both per row and in the ledger, never from the export.
          const fee=Math.round(expected.total*terms.stripeRate/10000)+terms.stripeFlat;
          requireState(row&&row.payment===expected.total&&row.refund===(o.refund?expected.total:0)&&
            row.fee===fee&&fee<=expected.total);
          observed.payments+=row.payment;observed.refunds+=row.refund;observed.stripe+=row.fee;
          return {id:o.id,units:o.units,outcome:o.refund?"restaurantRefund":o.used?"pickedUp":"noShow",
            restaurantPaysStripe:draft.refundStripe==="restaurant"};
        });
        const result=calculateDrop(terms,ledger,{remitter:draft.remitter,wholeDropCancelled:!!batch.cancelled});
        requireState(result.difference===0&&providerDifference(result,observed).balanced);
        // Only generated identifiers, enumerated outcomes and integer cents.
        const csv=["run,order,units,outcome,payment_cents,refund_cents,processing_cents",...ledger.map(o=>{
          const row=evidence.get(o.id)!;
          requireState(/^[0-9a-f-]{36}$/.test(o.id)&&/^[0-9a-f-]{36}:[1-9]\d*$/.test(version));
          return [version,o.id,o.units,o.outcome,row.payment,row.refund,row.fee].join(",");
        })].join("\r\n")+"\r\n";
        return {version,csv,receiptCount:ledger.length,paidUnits:paid.reduce((n,o)=>n+o.units,0),result};
      },clock);
    }
  };
}
