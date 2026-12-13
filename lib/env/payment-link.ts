/**
 * Payment-link validator (spec §76, UC-797). Pure: no I/O, no globals.
 *
 * Approved shape ONLY: https://buy.stripe.com/<id>[?query][#hash]
 *   - https, host exactly buy.stripe.com (no subdomain, no lookalike)
 *   - no username/password, no port
 *   - exactly one path segment, alphanumeric id
 *   - `/test_<id>` is a TEST-mode link, `/<id>` is a LIVE-mode link
 * Everything else is invalid. Callers treat invalid as "no checkout".
 */
export type PaymentMode = "test" | "live";
export type PaymentLinkCheck = { valid: true; mode: PaymentMode } | { valid: false };

const TEST_ID = /^test_[A-Za-z0-9]+$/;
const LIVE_ID = /^[A-Za-z0-9]+$/;

export function checkPaymentLink(input: unknown): PaymentLinkCheck {
  if (typeof input !== "string" || input === "" || /[\s\\]/.test(input)) return { valid: false };
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return { valid: false };
  }
  if (url.protocol !== "https:" || url.hostname !== "buy.stripe.com") return { valid: false };
  if (url.username || url.password || url.port) return { valid: false };
  // Reject a missing "//" form such as "https:buy.stripe.com/x" that URL tolerates.
  if (!/^https:\/\/buy\.stripe\.com(?=[/?#]|$)/i.test(input)) return { valid: false };
  const segments = url.pathname.split("/");
  if (segments.length !== 2 || segments[0] !== "") return { valid: false };
  const id = segments[1];
  if (TEST_ID.test(id)) return { valid: true, mode: "test" };
  if (LIVE_ID.test(id)) return { valid: true, mode: "live" };
  return { valid: false };
}

/** The only mode an environment may ever check out in. */
export function requiredPaymentMode(env: unknown): PaymentMode | null {
  return env === "staging" ? "test" : env === "production" ? "live" : null;
}

/**
 * The link to render for this environment marker, or null (disabled).
 * Null for a missing/invalid marker, an invalid link, or a mode mismatch.
 */
export function paymentLinkForEnv(input: unknown, marker: unknown): string | null {
  const need = requiredPaymentMode(marker);
  if (!need) return null;
  const c = checkPaymentLink(input);
  return c.valid && c.mode === need ? (input as string) : null;
}
