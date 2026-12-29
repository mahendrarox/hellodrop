// The app and Stripe's final submit screen display the same order-level quote.
export function paymentLine(units:number,unitCents:number,mode:"added"|"included",price:{tax:number;total:number}){
  const money=(cents:number)=>"$"+(cents/100).toFixed(2);
  const tax=mode==="included"?"Tax included":"Tax";
  return units+" × "+money(unitCents)+" = "+money(units*unitCents)+" · "+tax+" "+money(price.tax)+" · Total "+money(price.total);
}
