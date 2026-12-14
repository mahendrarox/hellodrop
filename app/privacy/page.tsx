import { SiteShell } from "../site-shell";

export const metadata = { title: "Privacy — HelloDrop", description: "How HelloDrop handles your mobile number for Drop Alerts." };

export default function Privacy() {
  return (
    <SiteShell ctaHref="/#drop-alerts">
      <article data-testid="privacy" className="hd-legal">
        <h1>Privacy</h1>
        <p>When you sign up for Drop Alerts we collect your mobile number, the area you chose, and the time you agreed to receive texts. We use them only to tell you about new Drops.</p>
        <h2>Sharing</h2>
        <p>We do not sell your number. Mobile numbers and text-messaging consent are never shared with third parties for their own marketing.</p>
        <h2>Your choices</h2>
        <p>Text STOP or use the Opt out button to be removed. Opting out deletes your number from our alert list.</p>
      </article>
    </SiteShell>
  );
}
