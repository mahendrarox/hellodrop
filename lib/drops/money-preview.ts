import {calculateDrop,type Order,type Terms,type Pay} from "../money/calculator";
import {decimal,issues,type Draft} from "./setup";

export function previewMoney(d:Draft,kind:"new"|"returning"){
  const errors=issues(d,0);
  if(errors[1]||errors[3])return null;
  const mode=kind==="new"?d.newPay:d.returningPay;
  const rate=kind==="new"?d.newRate:d.returningRate;
  const pay:Pay|undefined=mode==="none"?undefined:mode==="fixed"?
    {fixed:decimal(rate,99999)!}:{percent:decimal(rate,100)!};
  const terms:Terms={
    price:Number(d.price)*100,commissionRate:decimal(d.commission,100)!,
    tax:{mode:d.mode,rate:decimal(d.tax,100)!},stripeRate:290,stripeFlat:30,
    restaurantFee:{mode:d.feeMode,cents:d.feeMode==="none"?0:decimal(d.fee,99999)!,shortfall:"waive"}
  };
  const orders:Order[]=Array.from({length:Number(d.stock)},(_,i)=>({
    id:"preview-"+i,units:1,outcome:"pickedUp",influencer:pay,restaurantPaysStripe:d.refundStripe==="restaurant"
  }));
  const options={remitter:d.remitter};
  return {
    one:calculateDrop(terms,orders.slice(0,1),options),
    batch:calculateDrop(terms,orders,options),
    refund:calculateDrop(terms,[{...orders[0],outcome:"restaurantRefund"}],options)
  };
}
