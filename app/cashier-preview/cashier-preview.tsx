"use client";
import {brandRed} from "../../lib/brand";
import {useState} from "react";
import {LogoLockup} from "../logo-lockup";
import {cashierCode} from "../../lib/commerce/redemption-refund-candidate";
import {SAMPLE_PASS_TOKEN,SAMPLE_PASS_CODE} from "../../lib/commerce/sample-pass";
const sample={code:SAMPLE_PASS_CODE,token:SAMPLE_PASS_TOKEN,units:2};
type Status="paid"|"used"|"refund_pending";
const panel={background:"#fff",borderRadius:18,padding:20,boxShadow:"0 4px 24px #18181b0d"} as const;
const primary={width:"100%",border:0,borderRadius:12,background:brandRed,color:"#fff",fontSize:17,fontWeight:700,padding:"15px 12px",cursor:"pointer"} as const;
const secondary={...primary,background:"#fff",color:"#18181b",border:"1px solid #d4d4d8"} as const;
export function CashierPreview(){
  const [code,setCode]=useState(""),[status,setStatus]=useState<Status>("paid"),[message,setMessage]=useState(""),[reason,setReason]=useState("ran_out");
  const [refundOpen,setRefundOpen]=useState(false);
  function redeem(){
    try{
      // The real parser stays strict: only this staging fixture accepts its own preview link.
      const origin=window.location.origin;
      const value=code.trim()===new URL("/pass-preview/"+sample.token,origin).href?sample.token:cashierCode(code,origin);
      if(value!==sample.code&&value!==sample.token){setMessage("Pass not found.");return;}
      if(status==="used"){setMessage("Already used. Do not redeem again.");return;}
      if(status==="refund_pending"){setMessage("Refund pending. Do not redeem.");return;}
      setStatus("used");setMessage("Redeemed successfully.");setRefundOpen(false);
    }catch{setMessage("Invalid pickup code.");}
  }
  return <main style={{background:"#f6f4ef",minHeight:"100svh",color:"#18181b",fontFamily:"system-ui,sans-serif",padding:"12px 16px 32px"}}>
    <div style={{maxWidth:480,margin:"0 auto",display:"grid",gap:16}}>
      <div style={{background:"#fef3c7",color:"#78350f",padding:10,borderRadius:10,textAlign:"center",fontSize:13,fontWeight:650}}>Cashier sample · no payment, refund or pickup</div>
      <header style={{display:"flex",alignItems:"center",gap:16}}><div style={{width:65}}><LogoLockup/></div><div><h1 style={{fontSize:26,margin:0}}>Pickup counter</h1><p style={{margin:"2px 0",color:"#52525b"}}>Sample restaurant · Family Biryani</p></div></header>
      <section style={panel} aria-label="Redeem a pass">
        <label htmlFor="pickup-code" style={{fontWeight:650}}>Scan QR link or enter pass code</label>
        <input id="pickup-code" value={code} onChange={e=>setCode(e.target.value)} placeholder="Pass code or QR link" spellCheck={false} autoComplete="off"
          style={{width:"100%",boxSizing:"border-box",border:"1px solid #a1a1aa",fontSize:16,borderRadius:12,padding:14,margin:"10px 0 12px"}}/>
        <button onClick={redeem} style={primary}>Redeem pass</button>
        <button onClick={()=>setCode(sample.code)} style={{...secondary,marginTop:10}}>Use sample code</button>
        <p aria-live="polite" role="status" style={{color:status==="used"?"#166534":"#78350f",fontWeight:650,marginBottom:0}}>{message}</p>
      </section>
      <section style={panel} aria-label="Sample pickup">
        <p style={{fontSize:13,color:"#52525b",margin:0}}>Current pickup</p>
        <h2 style={{margin:"4px 0 5px",fontSize:22}}>Family Biryani × {sample.units}</h2>
        <p style={{letterSpacing:1,fontWeight:650,margin:"8px 0"}}>{sample.code}</p>
        <p style={{color:status==="paid"?"#166534":status==="used"?"#18181b":brandRed,fontWeight:700}}>{status==="paid"?"Paid · ready to redeem":status==="used"?"Used · collected":"Refund pending · invalid pass"}</p>
        {status==="paid"&&!refundOpen&&<button style={secondary} onClick={()=>setRefundOpen(true)}>Can’t fulfil</button>}
        {refundOpen&&status==="paid"&&<div style={{display:"grid",gap:12}}>
          <label htmlFor="failure-reason">Reason</label>
          <select id="failure-reason" value={reason} onChange={e=>setReason(e.target.value)} style={{padding:12,borderRadius:10,fontSize:16,background:"#fff"}}><option value="ran_out">Ran out</option><option value="wrong_item">Wrong item</option><option value="refused_valid_pass">Cannot honour pass</option></select>
          <button style={primary} onClick={()=>{setStatus("refund_pending");setMessage("Simulated full refund requested. Incident recorded.");setRefundOpen(false);}}>Confirm sample full refund</button>
          <button style={secondary} onClick={()=>setRefundOpen(false)}>Back</button>
        </div>}
        {status==="used"&&<p style={{color:"#52525b",fontSize:14}}>Used passes require admin review for a refund.</p>}
      </section>
      <button style={secondary} onClick={()=>{setCode("");setStatus("paid");setMessage("");setRefundOpen(false);}}>Reset sample</button>
    </div>
  </main>;
}
