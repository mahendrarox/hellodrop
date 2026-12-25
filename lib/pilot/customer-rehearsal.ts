import {simulation} from "../simulation/config";
import type {EnvLike} from "../env/guards";

// Explicit, private, synthetic UI rehearsal. A provider mode or any messaging
// opt-in is an unconditional refusal. No changes to public or Studio aliases.
export function customerRehearsal(env:EnvLike,host:string){
  if(env.HD_CUSTOMER_REHEARSAL_V2!=="1"||env.HD_PILOT!=="1"||(env.LIVE_PAYMENTS??"off")!=="off"||
    env.HELLODROP_ALLOW_SMS!=="false"||env.HD_STRIPE_TEST!==undefined||
    env.STRIPE_SECRET_KEY!==undefined||env.HD_TEST_WEBHOOK!==undefined||env.HD_VERIFY_PILOT!==undefined)return false;
  const mode=simulation(env);
  return mode==="pilot"&&host==="staging-site.hellodrop.ai"||
    mode==="loopback"&&/^127\.0\.0\.1:\d+$/.test(host);
}
export const rehearsalOffer={
  name:"Biryani Family Tray",restaurant:"Saffron Table",city:"Prosper",
  contents:["Family tray of chicken biryani","Cucumber raita"],
  address:"123 Sample Way, Prosper, TX (test address)",
  restaurantPhone:"+12025550190",supportPhone:"+12025550191",
} as const;
