import {notFound} from "next/navigation";
import {stagingEnabled} from "../../lib/env/staging-switch";
import {AlertSection,HomeMark} from "./forms";
import {TextPolicy} from "./policy";
export const dynamic="force-dynamic";
export const metadata={title:"HelloDrop Alerts",robots:{index:false,follow:false}};
export default function Alerts(){
  if(!stagingEnabled(process.env))notFound();
  return <main className="alerts-page">
    <div className="alerts-head"><HomeMark/></div>
    <AlertSection kind="alerts"/>
    <article>
      <h2>How alerts work</h2>
      <p>Enter your mobile number and check the box to request alerts for new Drops. You can buy without signing up. Order updates use separate permission.</p>
      <TextPolicy/>
      <p>If you previously replied STOP, your carrier may require you to reply START before alerts can resume.</p>
      <p><a href="/terms">Terms</a> · <a href="/privacy">Privacy Policy</a></p>
    </article>
  </main>;
}
