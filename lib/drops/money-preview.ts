import {calculateDrop,type Order,type Terms,type Pay} from "../money/calculator";
import {decimal,issues,moneyError,type Draft} from "./setup";

export function settlementTerms(d:Draft):Terms{
  if(moneyError(d))throw Error("Invalid terms");
  return {
    price:Number(d.price)*100,commissionRate:decimal(d.commission,100)!,
    tax:{mode:d.mode,rate:decimal(d.tax,100)!},stripeRate:290,stripeFlat:30,
    restaurantFee:{mode:d.feeMode,cents:d.feeMode==="none"?0:decimal(d.fee,99999)!,shortfall:"waive"}
  };
}

export function previewMoney(d:Draft,kind:"new"|"returning"){
  const errors=issues(d,0);
  if(errors[1]||errors[3])return null;
  const mode=kind==="new"?d.newPay:d.returningPay;
  const rate=kind==="new"?d.newRate:d.returningRate;
  const pay:Pay|undefined=mode==="none"?undefined:mode==="fixed"?
    {fixed:decimal(rate,99999)!}:{percent:decimal(rate,100)!};
  const terms=settlementTerms(d);
  const orders:Order[]=Array.from({length:Number(d.stock)},(_,i)=>({
    id:"preview-"+i,units:1,outcome:"pickedUp",influencer:pay,restaurantPaysStripe:d.refundStripe==="restaurant"
  }));
  const options={remitter:d.remitter};
  const at=(n:number)=>calculateDrop(terms,orders.slice(0,n),options);
  const one=at(1),batch=at(orders.length);
  // Identical one-unit orders. Revenue is commission plus collected fees,
  // capped by food. A per-Drop fee can cover losses only up to some volume.
  // Test actual calculator results, including cent rounding and the waiver.
  let breakEven:number|null=one.helloDrop>=0?1:null;
  let lastCovered:number|null=batch.helloDrop>=0?orders.length:null;
  if((one.helloDrop<0)!==(batch.helloDrop<0)){
    let lo=1,hi=orders.length;
    while(hi-lo>1){
      const mid=Math.floor((lo+hi)/2);
      if((at(mid).helloDrop<0)===(one.helloDrop<0))lo=mid;
      else hi=mid;
    }
    if(one.helloDrop<0)breakEven=hi;
    else lastCovered=lo;
  }
  return {
    one,batch,breakEven,lastCovered,
    refund:calculateDrop(terms,[{...orders[0],outcome:"restaurantRefund"}],options)
  };
}

// Display averages only, never post rounded averages to a settlement.
export function average(cents:number,orders:number){
  return Math.sign(cents)*Math.floor((Math.abs(cents)*2+orders)/(2*orders));
}
