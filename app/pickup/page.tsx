import {requireStageRole} from "../../lib/simulation/page-access";
import {notFound} from "next/navigation";
import {simulation} from "../../lib/simulation/config";
import {LogoLockup} from "../logo-lockup";
import css from "../rehearsal/journey.module.css";
import {Scanner} from "./scanner";

export const dynamic="force-dynamic";
export const metadata={title:"Pickup · HelloDrop",robots:{index:false,follow:false},referrer:"no-referrer" as const};
export default async function Pickup(){
  await requireStageRole("restaurant");
  if(!simulation(process.env))notFound();
  return <main className={css.page}><div className={css.wrap}>
    <header><LogoLockup size={74}/><h1>Saffron Table</h1></header>
    <section className={css.body}>
      <h2>Restaurant pickup</h2>
      <p>Simulated orders only · Prosper</p>
      <Scanner/>
    </section>
  </div></main>;
}
