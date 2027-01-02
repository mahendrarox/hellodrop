export type Pin={lat:number;lng:number;matched:string};
export function validPin(value:unknown):value is Pin{
  if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).length!==3)return false;
  const {lat,lng,matched}=value as Pin;
  return Number.isFinite(lat)&&lat>=25.8&&lat<=36.51&&Number.isFinite(lng)&&lng>=-106.66&&lng<=-93.5&&
    typeof matched==="string"&&matched.length<=250&&!/[\u0000-\u001f]/.test(matched)&&/,\s*TX(?:\s|,|$)/i.test(matched);
}
