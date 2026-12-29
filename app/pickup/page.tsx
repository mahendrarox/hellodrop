import {studioMarket} from "../../lib/drops/market";
import {requireStageRole} from "../../lib/simulation/page-access";
import {notFound} from "next/navigation";
import {simulation} from "../../lib/simulation/config";
import {LogoLockup} from "../logo-lockup";
import css from "../rehearsal/journey.module.css";
import {headers} from "next/headers";
import {customerRehearsal} from "../../lib/pilot/customer-rehearsal";
import {connected,runPin} from "../../lib/pilot/studio-run";
import {Scanner,RehearsalScanner,PickupRuns} from "./scanner";

export const dynamic="force-dynamic";
export const metadata={title:"Pickup · HelloDrop",robots:{index:false,follow:false},referrer:"no-referrer" as const};
export default async function Pickup(){
  await requireStageRole("restaurant");
  if(!simulation(process.env))notFound();
  const host=(await headers()).get("host")??"";
  const pinned=runPin(process.env,host);
  const offer=pinned?await connected(host).then(source=>source.read()).catch(()=>undefined):undefined;
  const custom=offer?.state.flexible?offer.terms:undefined;
  if(studioMarket())return <main className={css.page}><div className={css.wrap}>
    <header><LogoLockup size={74}/><h1>{custom?.restaurant??"Restaurant pickup"}</h1></header>
    <section className={css.body}>{offer?<RehearsalScanner studio dish={custom?.name??"Pickup"}/>:<p>{pinned?"Pickup lookup unavailable. Try again before handing over.":"No published Drops."}</p>}</section>
  </div></main>;
  if(pinned?.card)return <main className={css.page}><div className={css.wrap}>
    <header><LogoLockup size={74}/><h1>{custom?.restaurant??"Restaurant pickup"}</h1></header>
    <section className={css.body}>
      <p>Stripe test orders only</p>
      {custom?<RehearsalScanner studio dish={custom.name}/>:<p role="alert">Test order lookup is unavailable. Do not hand over while offline.</p>}
    </section>
  </div></main>;
  if(pinned)return <main className={css.page}><div className={css.wrap}>
    <PickupRuns custom={custom?{name:custom.name,restaurant:custom.restaurant,city:custom.city}:undefined} unavailable={!offer}/>
  </div></main>;
  return <main className={css.page}><div className={css.wrap}>
    <header><LogoLockup size={74}/><h1>Saffron Table</h1></header>
    <section className={css.body}>
      <h2>Restaurant pickup</h2>
      <p>Simulated orders only · Prosper</p>
      {customerRehearsal(process.env,host)?<RehearsalScanner/>:<Scanner/>}
    </section>
  </div></main>;
}
