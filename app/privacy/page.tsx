import {TextPolicy} from "../alerts/policy";
import {studioMarket} from "../../lib/drops/market";
import { SiteShell } from "../site-shell";
import "../home.css";

export const metadata = { title: "Privacy — HelloDrop", alternates: { canonical: "https://www.hellodrop.ai/privacy" } };

export default function PrivacyPage() {
  return (
    <SiteShell ctaHref="/#never-miss">
      <article className="hd-legal" data-testid="privacy-page">
        <h1>Privacy Policy</h1>
        <p>This explains what HelloDrop collects and how it is used.</p>
        <h2>What we collect</h2>
        <p>For Drop alerts we collect your mobile number, the page area, an optional ZIP code you enter, the time and wording of your consent, and the creator referral when available. A private browser cookie remembers your signup. We do not store a guessed city. At pickup, restaurants receive the name and phone number you give at the counter.</p>
        <h2>How we use it</h2>
        <p>We use your number only to send Drop alerts you asked for and to run your orders. We do not sell your number or share it for others&apos; marketing.</p>
        <h2>Opting out and deletion</h2>
        <p>Reply STOP to any alert to opt out. To have your number deleted, contact us through hellodrop.ai.</p>
        <h2>Storage</h2>
        <p>Text alerts are not live yet. Signups are stored on our server until the launch system is in place, and are not used to send messages before then. See also our <a href="/terms">Terms</a>.</p>
      {studioMarket()&&<TextPolicy/>}
      </article>
    </SiteShell>
  );
}
