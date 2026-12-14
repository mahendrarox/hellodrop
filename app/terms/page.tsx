import { SiteShell } from "../site-shell";
import "../home.css";

export const metadata = { title: "Terms — HelloDrop", alternates: { canonical: "https://www.hellodrop.ai/terms" } };

export default function Page() {
  return (
    <SiteShell>
      <section data-testid="legal-page" style={{ maxWidth: 720, margin: "0 auto", padding: "110px 20px 60px", lineHeight: 1.6 }}>
        <h1>Terms</h1>
        <p>HelloDrop lists limited, prepaid food Drops from local restaurants. Orders are prepaid and picked up at the restaurant; a Drop can sell out.</p><p>Text alerts and reminders are optional. You opt in with an unchecked box, we text only about what you chose, message and data rates may apply, and you can reply STOP or opt out in the page at any time.</p>
      </section>
    </SiteShell>
  );
}
