import {studioMarket} from "../../lib/drops/market";
import {requireStageRole} from "../../lib/simulation/page-access";
import {notFound} from "next/navigation";
import {simulation} from "../../lib/simulation/config";
import {LogoLockup} from "../logo-lockup";
import css from "../rehearsal/journey.module.css";
import {headers} from "next/headers";
import {customerRehearsal} from "../../lib/pilot/customer-rehearsal";
import {pickupDirectory,sameCounter} from "../../lib/pilot/pickup-directory";
import {publications} from "../../lib/pilot/publications";
import {connected,runPin} from "../../lib/pilot/studio-run";
import {Scanner,RehearsalScanner,PickupRuns} from "./scanner";

export const dynamic="force-dynamic";
export const metadata={title:"Pickup · HelloDrop",robots:{index:false,follow:false},referrer:"no-referrer" as const};
export default async function Pickup({searchParams}:{searchParams:Promise<{drop?:string|string[]}>}){
  await requireStageRole("restaurant");
  if(!simulation(process.env))notFound();
  const host=(await headers()).get("host")??"";
  if(process.env.HD_CATALOG_TEST==="1"){
    const target=(await searchParams).drop;
    const entries=await pickupDirectory(await publications(host));
    const locations=entries.filter((row,i)=>entries.findIndex(other=>sameCounter(other.terms,row.terms))===i);
    const current=target===undefined?(locations.length===1?locations[0]:undefined):
      entries.find(row=>row.entry.version===target);
    if(target!==undefined&&!current)notFound();
    return <main className={css.page}><div className={css.wrap}>
      <header><LogoLockup size={74}/><h1>{current?.terms.restaurant??"Restaurant orders"}</h1></header>
      <section className={css.body}>
        <a href="/pickup/approvals">Review submitted Drops</a>
        {current?<>{locations.length>1&&<p><a href="/pickup">Choose another restaurant</a></p>}
          <p>{current.terms.address} · {current.terms.city}</p>
          <h2>{current.terms.name}</h2>
          <RehearsalScanner key={current.entry.version} studio dish={current.terms.name} version={current.entry.version} dineIn={current.terms.format==="dine_in"}/>
          <h2>Drop times</h2>
          {entries.filter(row=>sameCounter(row.terms,current.terms)).map(({entry,terms})=>
            <p key={entry.version}><a href={"/pickup?drop="+entry.version}>{terms.date} · {terms.start}–{terms.end} CT · {terms.name}{terms.format==="dine_in"?" · Dine in":""}</a></p>)}
        </>:locations.map(({entry,terms})=><p key={entry.version}>
          <a href={"/pickup?drop="+entry.version}>{terms.restaurant} · {terms.address} · {terms.city} · {terms.date} · {terms.start}–{terms.end} CT</a>
        </p>)}
        {!entries.length&&<p>No upcoming pickups.</p>}
      </section></div></main>;
  }
  const pinned=runPin(process.env,host);
  const offer=pinned?await connected(host).then(source=>source.read()).catch(()=>undefined):undefined;
  const custom=offer?.state.flexible?offer.terms:undefined;
  if(studioMarket())return <main className={css.page}><div className={css.wrap}>
    <header><LogoLockup size={74}/><h1>{custom?.restaurant??"Restaurant orders"}</h1></header>
    <section className={css.body}>{offer?<RehearsalScanner studio dish={custom?.name??"Pickup"} dineIn={custom?.format==="dine_in"}/>:<p>{pinned?"Pickup lookup unavailable. Try again before handing over.":"No published Drops."}</p>}</section>
  </div></main>;
  if(pinned?.card)return <main className={css.page}><div className={css.wrap}>
    <header><LogoLockup size={74}/><h1>{custom?.restaurant??"Restaurant orders"}</h1></header>
    <section className={css.body}>
      <p>Stripe test orders only</p>
      {custom?<RehearsalScanner studio dish={custom.name} dineIn={custom.format==="dine_in"}/>:<p role="alert">Test order lookup is unavailable. Do not hand over while offline.</p>}
    </section>
  </div></main>;
  if(pinned)return <main className={css.page}><div className={css.wrap}>
    <PickupRuns custom={custom?{name:custom.name,restaurant:custom.restaurant,city:custom.city,dineIn:custom.format==="dine_in"}:undefined} unavailable={!offer}/>
  </div></main>;
  return <main className={css.page}><div className={css.wrap}>
    <header><LogoLockup size={74}/><h1>Saffron Table</h1></header>
    <section className={css.body}>
      <h2>Restaurant orders</h2>
      <p>Simulated orders only · Prosper</p>
      {customerRehearsal(process.env,host)?<RehearsalScanner/>:<Scanner/>}
    </section>
  </div></main>;
}
