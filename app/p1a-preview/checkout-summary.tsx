import type {ReactNode} from "react";
export function CheckoutSummary({name,poster,feeds,stock,children}:{name:string;poster?:string;feeds?:number;stock?:string;children?:ReactNode}){
  return <div className="checkout-summary">
    {poster&&<img src={poster} alt=""/>}
    <div><h2 className="p1b-title">{name}</h2>
      {feeds!==undefined&&<p>Feeds {feeds}</p>}{stock&&<p>{stock}</p>}{children}</div>
  </div>;
}
