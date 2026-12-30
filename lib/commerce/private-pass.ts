import QRCode from "qrcode";

export type PrivatePass={token:string;code:string;restaurant:string;address:string;drop:string;units:number;unitCents:number;
  pickupStart:string;pickupEnd:string;timeZone:string;pickupWindow:string;available:boolean};
const tokenPattern=/^[0-9a-f]{64}$/;
export function validPassToken(token:string){return tokenPattern.test(token);}
export function passUrl(origin:string,token:string,preview=false){
  if(!validPassToken(token))throw new Error("Invalid pass token");
  const base=new URL(origin);
  if(base.username||base.password||base.pathname!=="/"||base.search||base.hash||
    !(base.protocol==="https:"||base.protocol==="http:"&&["localhost","127.0.0.1"].includes(base.hostname)))throw new Error("Invalid trusted pass origin");
  return new URL((preview?"/pass-preview/":"/pass/")+token,base.origin).href;
}
// Reuse DealsPro app/ticket/[token]/page.tsx QR generator and rendering settings
// (d5dcf4d); only the opaque HelloDrop pass link is encoded, never buyer data.
export async function privatePassQr(origin:string,token:string,preview=false){
  return QRCode.toDataURL(passUrl(origin,token,preview),{width:240,margin:4,errorCorrectionLevel:"H",color:{dark:"#18181B",light:"#FFFFFF"}});
}
export function pickupLabel(p:PrivatePass){
  const fmt=new Intl.DateTimeFormat("en-US",{timeZone:p.timeZone,weekday:"short",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"});
  return fmt.format(new Date(p.pickupStart))+" – "+fmt.format(new Date(p.pickupEnd));
}
