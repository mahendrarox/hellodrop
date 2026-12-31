// Studio offer bounds. Prices are whole dollars in drafts and cents after checkout.
export const maxPriceDollars=750;
export const maxStockUnits=300;
export function validPriceCents(cents:number){
  return Number.isSafeInteger(cents)&&cents>=500&&cents<=maxPriceDollars*100&&cents%100===0;
}
