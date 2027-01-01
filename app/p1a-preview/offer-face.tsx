import type {ReactNode} from "react";
import type {DropRun} from "../../lib/feed/model";

/** The one Drop screen. The customer feed and Studio's "Preview as live" both
 * draw it, so a preview can never show a different design from the real page. */
export function OfferFace({run,seller,area,film,price,pickup,stock,left,details,clock,tabs,children}:{
  run:Pick<DropRun,"name"|"occasion">;seller:string;area:string;film:ReactNode;price?:string;
  pickup:string;stock:string;left:boolean;details?:ReactNode;clock?:ReactNode;tabs?:ReactNode;children?:ReactNode;
}){
  return <article className="market-offer">
    <div className="market-picture">{film}</div>
    <div className="p1a-content">
      <p>{seller} · {area}</p>
      {tabs}
      {run.occasion&&<p className="market-occasion" data-testid="drop-occasion">{run.occasion}</p>}
      <div className="market-title">
        <h1 aria-live="polite" data-testid="p1a-name">{run.name}</h1>
        {price&&<strong className="market-price" data-testid="p1a-price">{price}</strong>}
      </div>
      <p className="market-when">{pickup}</p>
      <div className="market-facts">
        <div><strong className={left?"market-left":undefined} data-testid="p1a-fact">{stock}</strong></div>
        {clock}
      </div>
      {children}
      {details&&<div className="market-more-row">{details}</div>}
    </div>
  </article>;
}
