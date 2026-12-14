import { SiteShell } from "../site-shell";
import "../home.css";

export const metadata = { title: "Privacy Policy — HelloDrop", alternates: { canonical: "https://www.hellodrop.ai/privacy" } };

export default function Page() {
  return (
    <SiteShell>
      <section data-testid="legal-page" style={{ maxWidth: 720, margin: "0 auto", padding: "110px 20px 60px", lineHeight: 1.6 }}>
        <h1>Privacy Policy</h1>
        <p>When you join a DropList, ask for a reminder or turn on local alerts, we store your mobile number, what you signed up for (restaurant, Drop or area), the consent wording you agreed to, and the time.</p><p>We use it only to send the texts you chose. We do not sell it. Opting out removes your active signup and records that you opted out.</p>
      </section>
    </SiteShell>
  );
}
