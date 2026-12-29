import QRCode from "qrcode";
import {mac} from "./ticket";
import {buyerReceipts} from "./run";
import {catalogScope} from "./publications";
import {runDatabase,studioRun} from "./studio-run";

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
