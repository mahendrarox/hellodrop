import {AlertsConsent} from "../../app/p1a-preview/alerts-consent";

// Offline fixture only. No action URL, storage, account or messaging service.
// The browser test extracts FormData locally. A dialog form cannot navigate.
export function StandaloneFixture({source}:{source:"homepage"|"sold_out"|"alerts"}){
  return <form method="dialog" autoComplete="off" style={{display:"grid",gap:10}}>
    <label>Mobile number
      <input type="tel" inputMode="tel" name="phone" required maxLength={24}
        aria-describedby="sample-range" style={{display:"block",minHeight:44,fontSize:16}}/>
    </label>
    <small id="sample-range">Test numbers only · 202-555-0100 to 0199 or 214-555-0100 to 0199</small>
    <AlertsConsent source={source} disabled={false}/>
    <button type="submit" style={{minHeight:44}}>Test request</button>
  </form>;
}
