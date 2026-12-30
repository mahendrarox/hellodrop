import type {StaticImageData} from "next/image";
import thali from "./dishes/thali.webp";
import naan from "./dishes/naan.webp";
import pulav from "./dishes/pulav.webp";
import goat from "./dishes/goat.webp";
import egg from "./dishes/egg.webp";
import jamun from "./dishes/jamun.webp";
import "./pitch.css";

/** Staging restaurant page. Sample dishes only: no restaurant names,
 * reviews, customer counts, sales promises or discounts. The public page is
 * separate until every sample is replaced with a licensed photo. */
export const pitch={
  title:"Sold before it's cooked.",
  line:"Grow your sales, one Drop at a time. Party packs for the big days. Exclusive dishes for the rest.",
};
const contact="mailto:hello@hellodrop.ai?subject="+encodeURIComponent("Run a Drop with us");
const dishes:[StaticImageData,string,string][]=[
  [thali,"Thali for Two","Dine in · Slow Thursday"],
  [naan,"Butter Naan & Paneer","Pickup · Friday night in"],
  [pulav,"Paneer Pulav Tray","Pickup · Family Sunday"],
  [goat,"Goat Biryani Tray","Pickup · Celebration"],
  [egg,"Egg Biryani Tray","Pickup · Game night"],
  [jamun,"Gulab Jamun Box","Pickup · Party dessert"],
];
const reasons=[
  ["Fill slow days","Turn a quiet Thursday into a planned one."],
  ["Meet new customers","People who follow the food, then find you."],
  ["Waste less","Orders are paid before you start cooking."],
  ["Do it again","A new Drop, a new reason to come back."],
];
const steps=[
  ["We suggest the Drop","Your best dish, the right price, the right day."],
  ["You approve it","Nothing goes live without your yes."],
  ["We market it","Influencers, groups, your page and your tables."],
  ["You cook what sold","Customers pick up or dine in. You get paid."],
];
export function Pitch(){
  return <div className="hd-pitch" data-testid="for-restaurants">
    <section className="hd-pitch-lead">
      <div>
        <h1>{pitch.title}</h1>
        <p>{pitch.line}</p>
        <a className="hd-pitch-button" href={contact}>Run a Drop with us</a>
      </div>
      {/* Decoration. The same dishes are named in the grid below. */}
      <div className="hd-pitch-fan" aria-hidden>
        {[pulav,thali,jamun].map(p=><img key={p.src} src={p.src} width={p.width} height={p.height} alt=""/>)}
      </div>
    </section>
    <section>
      <h2>Any dish can be a Drop.</h2>
      <p>One dish. One day. A limited number.</p>
      <ul className="hd-pitch-dishes">{dishes.map(([p,name,when])=><li key={name}>
        <img src={p.src} width={p.width} height={p.height} alt="" loading="lazy"/>
        <div><h3>{name}</h3><p>{when}</p></div>
      </li>)}</ul>
      <p className="hd-pitch-note">Sample dishes.</p>
    </section>
    <div className="hd-pitch-pair">
      <section>
        <h2>How it helps you grow</h2>
        <ul className="hd-pitch-reasons">{reasons.map(([title,body])=><li key={title}><h3>{title}</h3><p>{body}</p></li>)}</ul>
      </section>
      <section>
        <h2>How it works</h2>
        <ol className="hd-pitch-steps">{steps.map(([title,body])=><li key={title}><h3>{title}</h3><p>{body}</p></li>)}</ol>
      </section>
    </div>
    <section>
      <h2>No upfront cost.</h2>
      <p>We agree on one simple fee before anything goes live. If nothing sells, you don&apos;t pay for marketing.</p>
      <a className="hd-pitch-button" href={contact}>Run a Drop with us</a>
    </section>
  </div>;
}
