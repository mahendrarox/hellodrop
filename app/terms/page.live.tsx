import { SiteShell } from "../site-shell.live";
import "../home.css";

export const metadata = { title: "Terms — HelloDrop", alternates: { canonical: "https://www.hellodrop.ai/terms" } };

export default function TermsPage() {
  return (
    <SiteShell>
      <article className="hd-legal" data-testid="terms-page">
        <h1>Terms of Use</h1>
        <p>Updated December 24, 2026</p>
        <p>This site introduces HelloDrop and its planned restaurant pickup service. Ordering is not open.</p>
        <h2>Acceptable use</h2>
        <p>Use this site to learn about HelloDrop. Do not interfere with the site or its availability.</p>
        <h2>Changes</h2>
        <p>We may update these terms. Continued use means you accept the updated terms. See also our <a href="/privacy">Privacy Policy</a>.</p>
      </article>
    </SiteShell>
  );
}
