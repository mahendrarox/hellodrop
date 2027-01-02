import {mobileInput,editMobileInput} from "../../lib/drops/mobile-input";
import {useState,useId,type ReactNode} from "react";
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

type CheckoutFields={
  extended?:boolean;summary:ReactNode;fulfillment:ReactNode;children?:ReactNode;phoneHelp:ReactNode;
  sticky:boolean;busy:boolean;saving:boolean;practice?:boolean;
  total:string;tax:string;notice:string;button:string;onPay:(phone:string)=>void;
  initialPhone?:string;onPhoneChange?:(phone:string)=>void;
};

export function CheckoutForm({extended=true,summary,fulfillment,children,phoneHelp,sticky,busy,saving,practice,total,tax,notice,button,onPay,initialPhone="202-555-0100",onPhoneChange}:CheckoutFields){
  const [hint,guide]=useState(()=>initialPhone==="202-555-0100"?"":mobileInput(initialPhone,extended).hint);
  const guidance=useId();
  return <form className="p1b-details" style={sticky?{gap:5}:undefined} autoComplete="off" onSubmit={event=>{
        event.preventDefault();
        if(busy)return;
        const phone=mobileInput(String(new FormData(event.currentTarget).get("phone")??""),extended);
        if(!phone.complete){guide(phone.hint||"Enter your mobile number");return;}
        onPay(phone.value);
      }}>
        <div className="checkout-top-card">{summary}
        {fulfillment}</div>
        <div className="checkout-phone-card"><label>Mobile number<input name="phone" type="tel" inputMode="tel" readOnly={practice} autoComplete={practice?"off":"tel"}
          onFocus={event=>{const field=event.currentTarget;requestAnimationFrame(()=>field.scrollIntoView({block:"center"}));}} required maxLength={24} disabled={saving}
          onChange={e=>{const next=editMobileInput(e.currentTarget,extended,(e.nativeEvent as InputEvent).inputType);guide(next.hint);onPhoneChange?.(e.currentTarget.value);}}
          aria-describedby={"fictional "+guidance} placeholder="202-555-0100" defaultValue={initialPhone}
          style={{display:"block",boxSizing:"border-box",width:"100%",fontSize:16,border:"1px solid #d8d1cc",borderRadius:13,padding:9,marginTop:3}}/></label>
        <small id={guidance} aria-live="polite">{hint}</small>{phoneHelp}</div>
        {children}
        <div data-testid="checkout-total-pay" style={sticky?{
          position:"sticky",bottom:0,zIndex:1,background:"#fff",padding:"8px 0 max(6px, env(safe-area-inset-bottom))",
          borderTop:"1px solid #d8d1cc",display:"grid",gap:6
        }:{display:"contents"}}>
          <div className="checkout-total-row"><strong className="checkout-total">Total {total}</strong><small>{tax}</small></div>
          <small>{notice}</small>
          <button className="p1b-action trial-cta" disabled={busy}>{button}</button>
        </div>
      </form>;
}
