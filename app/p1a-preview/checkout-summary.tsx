import type {ReactNode} from "react";
export function CheckoutSummary({name,poster,feeds,stock,children}:{name:string;poster?:string;feeds?:number;stock?:string;children?:ReactNode}){
  return <div className="checkout-summary">
    {poster&&<img src={poster} alt=""/>}
    <div><h2 className="p1b-title">{name}</h2>
      {feeds!==undefined&&<p>Feeds {feeds}</p>}{stock&&<p>{stock}</p>}{children}</div>
  </div>;
}

export function CheckoutQuantity({count,max,disabled=false,onChange}:{count:number;max:number;disabled?:boolean;onChange:(count:number)=>void}){
  if(max<=1)return null;
  return <div className="checkout-quantity" role="group" aria-label="Quantity">
    {max>1&&<button type="button" className="p1b-small" aria-label="Remove one" disabled={disabled||count<=1} onClick={()=>onChange(count-1)}>−</button>}
    <output>{count}</output>
    {max>1&&<button type="button" className="p1b-small" aria-label="Add one" disabled={disabled||count>=max} onClick={()=>onChange(count+1)}>+</button>}
  </div>;
}

export const testRefundCopy="Full simulated refund including tax until claims close. No refunds after cutoff or for no-shows. Limit 2 cancellations per phone per Drop. After 2, this number cannot claim again on this Drop.";
