import { SiteShell } from "../site-shell.live";
import "../home.css";

export const metadata = { title: "Privacy — HelloDrop", alternates: { canonical: "https://www.hellodrop.ai/privacy" } };

export default function PrivacyPage() {
  return (
    <SiteShell>
      <article className="hd-legal" data-testid="privacy-page">
        <h1>Privacy Policy</h1>
        <p>Updated December 24, 2026</p>
        <p>You can browse HelloDrop without providing your name or mobile number.</p>
        <p>For the rules that apply when you visit, see our <a href="/terms">Terms of Use</a>.</p>
      </article>
    </SiteShell>
  );
}
