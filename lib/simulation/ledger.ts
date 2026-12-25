import {randomBytes} from "node:crypto";
import {fixturePhone} from "../commerce/direct-checkout";

type Claim = {
  buyer:string; phone:string; units:number; id:string; expires:number;
  paid?:number; code?:string; used?:number;
};
export type Run = {start:number|null; claims:Claim[]; misses:number[]};
export type Store = {
  load():Promise<{run:Run;etag:string}|null>;
  save(run:Run,etag?:string):Promise<boolean>;
};
export type Action = "offer"|"hold"|"complete"|"check"|"redeem";
export type Command = {action:Action;buyer:string;staff:boolean;paused:boolean;units?:unknown;phone?:unknown;id?:unknown;previous?:unknown;code?:unknown};
const minute=60000, duration=1440*minute;
const iso=(time:number)=>new Date(time).toISOString();
const cents=3200;
const quantity=(claims:Claim[])=>claims.reduce((sum,c)=>sum+c.units,0);
const failure=(error:string)=>({error});

// A single private object holds this one restaurant's nine synthetic trays.
// Retry the entire decision with fresh time and stock on a competing write.
export async function transact(store:Store,cmd:Command,clock=Date.now){
  for(let attempt=0;attempt<6;attempt++){
    const snapshot=await store.load();
    const now=clock();
    const prior=snapshot?.run;
    const run:Run=prior && (prior.start===null || now<prior.start+duration)
      ? prior : {start:null,claims:[],misses:prior?.misses??[]};
    const before=JSON.stringify(run);
    const result=decide(run,cmd,now);
    if(before===JSON.stringify(run)||await store.save(run,snapshot?.etag))return result;
  }
  throw Error("Concurrent change");
}

function decide(run:Run,cmd:Command,now:number){
  const start=run.start??now,end=start+duration;
  if(cmd.action==="check"||cmd.action==="redeem"){
    if(!cmd.staff)return failure("staff");
    if(now<start||now>=end)return failure("window");
    run.misses=run.misses.filter(t=>t>now-minute);
    if(run.misses.length>=5)return failure("rate");
    const code=typeof cmd.code==="string"?cmd.code.trim().toUpperCase():"";
    const pass=run.claims.find(c=>c.paid && c.code===code);
    if(!pass){
      run.misses.push(now);
      return failure("invalid");
    }
    if(pass.used)return {error:"used",used:iso(pass.used)};
    if(cmd.action==="redeem")pass.used=now;
    return {units:pass.units,total:pass.units*cents,used:pass.used?iso(pass.used):null};
  }
  run.claims=run.claims.filter(c=>c.paid||c.expires>now);
  // Claims are appended in order. Keep all paid rows for replay protection,
  // inventory and per-phone limits, but restore only the latest checkout.
  let mine=run.claims.slice().reverse().find(c=>c.buyer===cmd.buyer);
  const closed=cmd.paused||now<start||now+5*minute>=end;
  if(cmd.action==="hold"&&(!mine||mine.used)){
    // Bind the new intent to the redeemed receipt the buyer actually saw.
    // An old form cannot silently open another checkout after pickup or rollover.
    if(cmd.previous!==mine?.code)return failure("expired");
    if(closed)return failure("paused");
    const phone=fixturePhone(cmd.phone),units=cmd.units;
    if(!phone||typeof units!=="number"||!Number.isInteger(units)||units<1||units>4)return failure("input");
    const same=run.claims.filter(c=>c.phone===phone);
    if(same.some(c=>!c.paid))return failure("wait");
    if(quantity(same)+units>4)return failure("limit");
    if(quantity(run.claims)+units>9)return failure("capacity");
    mine={buyer:cmd.buyer,phone,units,id:randomBytes(16).toString("hex"),expires:now+5*minute};
    run.start=start;
    run.claims.push(mine);
  }
  if(cmd.action==="complete"){
    if(!mine||cmd.id!==mine.id)return failure("expired");
    if(!mine.paid){
      let code:string;
      do {code=randomBytes(6).toString("hex").toUpperCase();} while(run.claims.some(c=>c.code===code));
      mine.code=code;
      mine.paid=now;
    }
  }
  return {
    name:"Biryani Family Tray",seller:"Saffron Table",address:"Prosper",zone:"America/Chicago",
    claimWindow:!closed&&run.start!==null?{asOf:now,closesAt:end-5*minute}:undefined,
    pickupStart:iso(start),pickupEnd:iso(end),limit:4,cents,closed,
    free:9-quantity(run.claims),soldOut:quantity(run.claims.filter(c=>c.paid))===9,
    own:mine&&!mine.paid?{id:mine.id,units:mine.units,expiresAt:iso(mine.expires),pending:false}:null,
    receipt:mine?.paid?{units:mine.units,code:mine.code!,used:mine.used?iso(mine.used):null}:null
  };
}
