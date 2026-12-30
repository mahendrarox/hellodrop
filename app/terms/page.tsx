import {TextPolicy} from "../alerts/policy";
import {studioMarket} from "../../lib/drops/market";
import { SiteShell } from "../site-shell";
import "../home.css";

export const metadata = { title: "Terms — HelloDrop", alternates: { canonical: "https://www.hellodrop.ai/terms" } };

export default function TermsPage() {
  return (
    <SiteShell ctaHref="/#never-miss">
      <article className="hd-legal" data-testid="terms-page">
        <h1>Terms of Use</h1>
        <p>HelloDrop shows limited, prepaid food Drops from local restaurants. By using this site you agree to these terms.</p>
        <h2>Drops and orders</h2>
        <p>Drops are limited in quantity. Prepay, then pick up or dine in during the window shown for that Drop. Each restaurant is responsible for its food and service.</p>
        {studioMarket()?<TextPolicy/>:<><h2>Drop alerts by text</h2>
        <p>If you sign up for Drop alerts you agree to receive text messages about new Drops in the area you chose. Consent is not a condition of any purchase. Message and data rates may apply. Reply STOP at any time to opt out. Text alerts are not live yet; until they launch, we only save your signup.</p></>}
        <h2>Acceptable use</h2>
        <p>Do not misuse the site, submit another person&apos;s number without permission, or attempt to disrupt the service.</p>
        <h2>Changes</h2>
        <p>We may update these terms. Continued use means you accept the updated terms. See also our <a href="/privacy">Privacy Policy</a>.</p>
      </article>
    </SiteShell>
  );
}
