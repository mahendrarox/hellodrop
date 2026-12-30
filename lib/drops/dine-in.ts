import {fulfillment} from "../alerts/placement";

/** One Drop is either picked up or eaten at the restaurant. Old saved Drops have
 * no choice recorded and stay pickup, so their signed terms never change. */
export function serving(dineIn:boolean|undefined){
  const type=dineIn?"dine_in" as const:"pickup" as const;
  return {...fulfillment(type),type,
    address:dineIn?"Restaurant address":"Pickup address",
    done:dineIn?"Already seated":"Already picked up",
    refuse:dineIn?"Do not seat this pass again.":"Do not hand over again.",
    action:dineIn?"Seat guests":"Hand over",
    ready:dineIn?"Dine-in confirmed":"Pickup confirmed"};
}
// Locked wording, build spec F-11 and DI-4.
export const seatingLine="Walk in. Seating is first come, first served.";
export function guests(count:number){
  return "Covers "+count+(count===1?" person":" people");
}
