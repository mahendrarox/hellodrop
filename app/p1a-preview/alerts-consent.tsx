import {useId} from "react";
import {nextDropLabel,nextDropTerms,nextDropWordingVersion} from "../../lib/pilot/next-drop";
import {privacy,splitDisclosureForLinks,terms} from "../../lib/droplist/copy";

const links=splitDisclosureForLinks(nextDropTerms);
const linkStyle={color:"#141414",textDecoration:"underline"};

// A checkout must work without the tick. A standalone request requires it.
// The server separately validates the submitted version and literal consent.
export function AlertsConsent({source,disabled}:{source:"checkout"|"homepage"|"sold_out"|"alerts";disabled:boolean}){
  const id=useId();
  const description=source==="checkout"?"next-drop-disclosure":id;
  return <>
    <label style={{display:"flex",alignItems:"center",gap:10,minHeight:44,fontSize:15,lineHeight:1.35}}>
      <input type="checkbox" name="nextDrop" disabled={disabled} required={source!=="checkout"}
        autoComplete="off" aria-describedby={description}
        style={{width:21,height:21,flexShrink:0,margin:0,accentColor:"var(--brand)"}}/>
      {nextDropLabel}
    </label>
    <small id={description} style={{fontSize:12,lineHeight:1.45,color:"#414141"}}>
      {links.pre}<a style={linkStyle} href="/terms" target="_blank" rel="noopener noreferrer">{terms}</a>{links.between}<a style={linkStyle} href="/privacy" target="_blank" rel="noopener noreferrer">{privacy}</a>{links.post}
    </small>
    <input type="hidden" name="nextDropVersion" value={nextDropWordingVersion}/>
  </>;
}
