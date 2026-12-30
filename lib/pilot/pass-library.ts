import QRCode from "qrcode";
import {mac} from "./ticket";
import {buyerReceipts} from "./run";
import {catalogScope} from "./publications";
import {connected,runPin,runDatabase,studioRun} from "./studio-run";

// Called only after requirePilot("customer"). Do not accept a buyer from URL or form data.
export async function passLibrary(host:string,visitor:string|undefined){
 if(!catalogScope(process.env,host))throw Error("Pass library unavailable");
 if(!visitor||!/^[a-f0-9]{64}$/.test(visitor))return [];
 const db=await runDatabase();
 const buyer=mac("studio-buyer:"+visitor);
 const {rows}=await db.query<{id:string;version:number;card:boolean}>(
   "SELECT * FROM hd_studio.pass_versions($1)",[buyer]);
 const now=Date.now();
 const results=[];
 for(const {id,version,card} of rows){
   const source=studioRun(db,{id,revision:version,card});
   const {batch}=await source.store(false).load();
   const {terms:d}=await source.read();
   for(const r of buyerReceipts(batch,buyer,now)){
     const offer={name:d.name,seller:d.restaurant,address:d.address+", "+d.city,zone:"America/Chicago" as const,
       cents:Number(d.price)*100,pickupStart:r.pickupStart,pickupEnd:r.pickupEnd,details:{address:d.address+", "+d.city,contents:d.contents.split("\n")}};
     const qr=r.used||r.expired?"":await QRCode.toDataURL("HD1:"+r.code,{width:480,margin:4,errorCorrectionLevel:"M"});
     results.push({offer,receipt:{...r,qr,code:qr?r.code:""}});
   }
 }
 return results;
}

// Customer-only server render. Return a boolean, never a buyer ID or order.
export async function hasDevicePass(host:string,visitor:string|undefined){
 if(!visitor||!/^[a-f0-9]{64}$/.test(visitor))return false;
 const buyer=mac("studio-buyer:"+visitor);
 if(catalogScope(process.env,host)){
   const db=await runDatabase();
   const result=await db.query<{found:boolean}>(
     "SELECT EXISTS(SELECT FROM hd_studio.pass_versions($1)) AS found",[buyer]);
   return result.rows[0]?.found===true;
 }
 if(!runPin(process.env,host))return false;
 const {batch}=await (await connected(host)).store(false).load();
 return [batch,...batch.history??[]].some(b=>buyerReceipts(b,buyer,Date.now()).length>0||
   !b.mode&&b.orders.some(o=>o.buyer===buyer&&o.customerRefund&&o.refund===o.customerRefund.at));
}
