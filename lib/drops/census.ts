import type {Draft} from "./setup";
import {validPin,type Pin} from "./restaurant-pin";

const endpoint="https://geocoding.geo.census.gov/geocoder/locations/onelineaddress";
const limit=32768;
export async function lookup(address:string,city:string,request:typeof fetch):Promise<Pin|null>{
  const town=city.trim().replace(/,?\s+(TX|Texas)$/i,"").trim();
  if(!/^\d+\s+\S/.test(address.trim())||!town||/[\r\n@]/.test(address+city))return null;
  try{
    const url=new URL(endpoint);
    url.search=new URLSearchParams({address:address.trim()+", "+town+", TX",benchmark:"Public_AR_Current",format:"json"}).toString();
    const response=await request(url,{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(1800)});
    if(!response.ok||!response.body||Number(response.headers.get("content-length"))>limit){
      await response.body?.cancel();return null;
    }
    const reader=response.body.getReader(),decoder=new TextDecoder("utf-8",{fatal:true});
    let size=0,text="";
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>limit){await reader.cancel();return null;}
      text+=decoder.decode(value,{stream:true});
    }
    const list=JSON.parse(text+decoder.decode())?.result?.addressMatches;
    if(!Array.isArray(list)||list.length!==1)return null;
    const m=list[0],parts=m.addressComponents;
    if(parts?.state!=="TX"||parts.city?.trim().toLowerCase()!==town.toLowerCase())return null;
    const pin={lat:m.coordinates?.y,lng:m.coordinates?.x,matched:m.matchedAddress};
    return validPin(pin)?pin:null;
  }catch{return null;}
}

// Never trust a browser-supplied pin. JSONB saves merge into prior terms,
// so explicitly overwrite a prior pin with null when the new lookup fails.
export async function locateDraft(input:Draft,prior:Draft|undefined,request:typeof fetch,retry=false){
  const draft={...input};
  delete draft.restaurantPin;
  const same=prior&&prior.address===draft.address&&prior.city===draft.city;
  // An old revision without a pin gets one attempt on its next save.
  // A checked-but-unmatched address is only retried by an explicit request.
  if(same&&prior.restaurantPin!==undefined&&(prior.restaurantPin!==null||!retry)){
    draft.restaurantPin=prior.restaurantPin;
  }else if(draft.address.trim()&&draft.city.trim()||prior?.restaurantPin!==undefined){
    draft.restaurantPin=await lookup(draft.address,draft.city,request);
  }
  return draft;
}
