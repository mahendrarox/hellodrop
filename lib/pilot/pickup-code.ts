import {randomInt} from "node:crypto";

// Damm check digit: 1,000 valid four-character codes, including leading zeros.
const table=[
  [0,3,1,7,5,9,8,6,4,2],[7,0,9,2,1,5,4,8,6,3],
  [4,2,0,6,8,7,1,3,5,9],[1,7,5,0,9,8,3,4,2,6],
  [6,1,2,3,0,4,5,9,7,8],[3,6,7,4,2,0,9,5,8,1],
  [5,8,6,9,7,2,0,1,3,4],[8,9,4,5,3,6,2,0,1,7],
  [9,4,3,8,6,1,7,2,0,5],[2,5,8,1,4,3,6,7,9,0]
];
function state(s:string) {return [...s].reduce((n,d)=>table[n][Number(d)],0);}
export function checkPickupCode(value:string){return /^\d{4}$/.test(value)&&state(value)===0;}
export function pickupCodeFor(n:number){
  const s=String(n).padStart(3,"0");return s+state(s);
}
export function allocatePickupCode(used:ReadonlySet<string>){
  const free=Array.from({length:1000},(_,i)=>pickupCodeFor(i)).filter(c=>!used.has(c));
  return free.length?free[randomInt(free.length)]:undefined;
}
