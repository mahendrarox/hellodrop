import {useId,useState} from "react";
import {nextDropLabel,nextDropTerms,nextDropWordingVersion} from "../../lib/pilot/next-drop";
import {privacy,splitDisclosureForLinks,terms} from "../../lib/droplist/copy";

const links=splitDisclosureForLinks(nextDropTerms);
const linkStyle={color:"#18181b",textDecoration:"underline"};

// A checkout must work without the tick. A standalone request requires it.
// The server separately validates the submitted version and literal consent.
export function AlertsConsent({source,disabled}:{source:"checkout"|"homepage"|"sold_out"|"alerts";disabled:boolean}){
  const id=useId();
  const [checked,tick]=useState(false);
  const description=source==="checkout"?"next-drop-disclosure":id;
  return <div className="hd-consent" style={{background:checked?"#fff":undefined,color:"#18181b",borderRadius:10,boxShadow:checked?"inset 0 0 0 2px #15803d":undefined,padding:checked?6:0}}>
    <label style={{display:"flex",alignItems:"center",gap:10,minHeight:44,fontSize:15,lineHeight:1.35}}>
      <input type="checkbox" name="nextDrop" disabled={disabled} required={source!=="checkout"}
        onChange={e=>tick(e.currentTarget.checked)} autoComplete="off" aria-describedby={description}
        style={{width:21,height:21,flexShrink:0,margin:0,accentColor:"#15803d"}}/>
      {nextDropLabel}
    </label>
    {checked&&<small role="status" style={{display:"block",color:"#15803d"}}>HelloDrop will text you when a new Drop opens near you.</small>}
    <small id={description} style={{display:"block",fontSize:12,lineHeight:1.35,color:"#52525b"}}>
      {links.pre}<a style={linkStyle} href="/terms" target="_blank" rel="noopener noreferrer">{terms}</a>{links.between}<a style={linkStyle} href="/privacy" target="_blank" rel="noopener noreferrer">{privacy}</a>{links.post}
    </small>
    <input type="hidden" name="nextDropVersion" value={nextDropWordingVersion}/>
  </div>;
}
