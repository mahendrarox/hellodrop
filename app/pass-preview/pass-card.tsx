import {brandRed} from "../../lib/brand";
import { LogoLockup } from "../logo-lockup";
import { pickupLabel, type PrivatePass } from "../../lib/commerce/private-pass";

export function PassCard({pass,qr}:{pass:PrivatePass;qr:string}){
  return <main style={{minHeight:"100svh",background:"#f6f4ef",color:"#18181b",padding:"24px 16px",fontFamily:"system-ui,sans-serif"}}>
    <article aria-label="Private pickup pass" style={{maxWidth:420,margin:"0 auto",background:"white",borderRadius:24,padding:24,boxShadow:"0 12px 48px #18181b12"}}>
      <header style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12}}>
        <div style={{width:74}} aria-label="HelloDrop"><LogoLockup/></div>
        <strong style={{color:pass.available?"#166534":brandRed}}>{pass.available?"Paid · Pickup pass":"Pass unavailable"}</strong>
      </header>
      <h1 style={{fontSize:28,lineHeight:1.15,margin:"18px 0 4px"}}>{pass.drop}</h1>
      <p style={{fontWeight:650,margin:"0 0 6px"}}>{pass.restaurant}</p>
      <p style={{fontSize:14,color:"#52525b",margin:0}}>{pass.address}</p>
      <dl style={{display:"grid",gridTemplateColumns:"1fr 1fr",margin:"24px 0 16px",gap:12}}>
        <div><dt style={{fontSize:13,color:"#52525b"}}>Quantity</dt><dd style={{margin:0,fontSize:22,fontWeight:700}}>{pass.units}</dd></div>
        <div><dt style={{fontSize:13,color:"#52525b"}}>Paid</dt><dd style={{margin:0,fontSize:22,fontWeight:700}}>{new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(pass.units*pass.unitCents/100)}</dd></div>
        <div style={{gridColumn:"1 / -1"}}><dt style={{fontSize:13,color:"#52525b"}}>Restaurant pickup</dt><dd style={{margin:0,fontWeight:650}}>{pickupLabel(pass)}</dd></div>
      </dl>
      {pass.available?<section style={{textAlign:"center",borderTop:"1px dashed #a1a1aa",paddingTop:20}}>
        {/* Server-generated PNG. No external image request, no buyer information. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={qr} alt="Pickup pass QR code" width={240} height={240} style={{maxWidth:"100%",height:"auto",display:"block",margin:"0 auto"}}/>
        <p style={{fontSize:19,letterSpacing:2,fontWeight:700,margin:"8px 0 12px",overflowWrap:"anywhere"}}>{pass.code}</p>
        <p style={{fontSize:15,margin:0,fontWeight:600}}>Already paid. Show this pass at the counter.</p>
      </section>:<p>This pass cannot be used for pickup.</p>}
    </article>
  </main>;
}
