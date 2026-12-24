import { SiteShell } from "../site-shell.live";
import "../home.css";

export const metadata = { title: "Terms — HelloDrop", alternates: { canonical: "https://www.hellodrop.ai/terms" } };

export default function TermsPage() {
  return (
    <SiteShell>
      <article className="hd-legal" data-testid="terms-page">
        <h1>Terms of Use</h1>
        <p>HelloDrop shows limited, prepaid food Drops from local restaurants. By using this site you agree to these terms.</p>
        <h2>Drops and orders</h2>
        <p>Drops are limited in quantity. Orders are prepaid and picked up at the restaurant during the stated window. Each restaurant is responsible for its food and its pickup.</p>
        <h2>Acceptable use</h2>
        <p>Use this site to learn about HelloDrop. Do not interfere with the site or its availability.</p>
        <h2>Changes</h2>
        <p>We may update these terms. Continued use means you accept the updated terms. See also our <a href="/privacy">Privacy Policy</a>.</p>
      </article>
    </SiteShell>
  );
}
