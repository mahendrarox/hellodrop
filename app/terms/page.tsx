import { SiteShell } from "../site-shell";

export const metadata = { title: "Terms — HelloDrop", description: "Terms of use for HelloDrop and Drop Alerts text messages." };

export default function Terms() {
  return (
    <SiteShell ctaHref="/#drop-alerts">
      <article data-testid="terms" className="hd-legal">
        <h1>Terms</h1>
        <p>HelloDrop lists limited-batch food Drops from local restaurants. Orders are prepaid and picked up fresh at the restaurant. Quantities are limited and a Drop can sell out.</p>
        <h2>Drop Alerts text messages</h2>
        <p>If you sign up for Drop Alerts, you agree to receive text messages about new Drops in the area you choose (Prosper or Frisco). Consent is not a condition of any purchase. Message frequency varies. Message and data rates may apply.</p>
        <p>Text STOP at any time to opt out, or use the Opt out button after you sign up. We will then stop texting you and remove your number.</p>
        <h2>Changes</h2>
        <p>We may update these terms as HelloDrop grows. Questions can be sent through the restaurant partner page.</p>
      </article>
    </SiteShell>
  );
}
