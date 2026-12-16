import { paymentLink } from "../lib/release/legacy-claim";

/** The same non-tappable or enabled control is used on the card and sticky bar.
 * A non-null href comes from the server launch gate, never from a public env read.
 */
export function ClaimAction({ href, price }: { href?: string | null; price: string }) {
  const destination = paymentLink(href);
  return destination
    ? <a className="hd-action" target="_blank" rel="noopener noreferrer" href={destination}>Claim this Drop — {price}</a>
    : <button className="hd-action hd-soon" disabled>Back soon</button>;
}
