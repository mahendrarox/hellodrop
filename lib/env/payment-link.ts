/**
 * Payment-link validation (spec §76 UC-797–UC-800). Pure and fail-closed.
 *
 * Approved shape, and only this: https://buy.stripe.com/<id> (live) or
 * https://buy.stripe.com/test_<id> (test), id alphanumeric, one path
 * segment, no credentials, no port. An optional query and fragment are
 * allowed (site attribution rides on the query). Anything else — other
 * hosts, checkout.stripe.com, subdomains, lookalikes, http, empty or
 * multi-segment paths — is invalid.
 */
export type PaymentMode = "test" | "live";
export type AppEnvironment = "staging" | "production";

export type ParsedPaymentLink = {
  mode: PaymentMode;
  /** https://buy.stripe.com/<segment>, no query or fragment. */
  base: string;
  /** Raw query string without the leading "?" ("" when none or bare "?"). */
  query: string;
  /** Raw fragment without the leading "#", or null. */
  fragment: string | null;
};

const LINK_RE = /^https:\/\/buy\.stripe\.com\/(test_)?([A-Za-z0-9]+)(?:\?([^#\s\\]*))?(?:#([^\s\\]*))?$/;

export function parsePaymentLink(input: unknown): ParsedPaymentLink | null {
  if (typeof input !== "string") return null;
  const m = LINK_RE.exec(input);
  if (!m) return null;
  const [, testPrefix, id, query, fragment] = m;
  return {
    mode: testPrefix ? "test" : "live",
    base: `https://buy.stripe.com/${testPrefix ?? ""}${id}`,
    query: query ?? "",
    fragment: fragment ?? null,
  };
}

/** "none" = unset (allowed: Opening soon), "invalid" = set but not approved. */
export function paymentModeOf(input: string | undefined): PaymentMode | "none" | "invalid" {
  if (input === undefined || input === "") return "none";
  return parsePaymentLink(input)?.mode ?? "invalid";
}

export const ATTRIBUTION_KEY = "client_reference_id";
export const ATTRIBUTION_VALUE = "hellodrop-site";

/**
 * Attach site attribution by parsing, never by string concatenation.
 * A "?" is the query delimiter only when it is the first one; later "?"
 * stay inside a value. Existing parameters are preserved byte-for-byte,
 * any pre-existing client_reference_id is dropped, and exactly one
 * independent client_reference_id=hellodrop-site is appended.
 */
export function attributePaymentLink(link: ParsedPaymentLink): string {
  const kept = link.query
    .split("&")
    .filter((pair) => pair !== "" && new URLSearchParams(pair).keys().next().value !== ATTRIBUTION_KEY);
  kept.push(`${ATTRIBUTION_KEY}=${ATTRIBUTION_VALUE}`);
  return `${link.base}?${kept.join("&")}${link.fragment === null ? "" : `#${link.fragment}`}`;
}

/** Hosts that are production. Anything else is not production. */
export const PRODUCTION_HOSTS = ["hellodrop.ai", "www.hellodrop.ai", "studio.hellodrop.ai"] as const;

export function hostMatchesEnvironment(appEnv: AppEnvironment, host: string): boolean {
  const isProd = (PRODUCTION_HOSTS as readonly string[]).includes(host.toLowerCase());
  return appEnv === "production" ? isProd : !isProd;
}

/**
 * The attributed checkout href, or null (render disabled "Opening soon").
 * Requires: marker exactly staging|production, an approved link whose mode
 * fits that environment (staging=test, production=live), and a browser
 * host that belongs to that environment.
 */
export function checkoutHref(
  url: string | undefined,
  appEnv: string | undefined,
  host: string | undefined,
): string | null {
  if (appEnv !== "staging" && appEnv !== "production") return null;
  if (!host || !hostMatchesEnvironment(appEnv, host)) return null;
  const link = parsePaymentLink(url);
  if (!link) return null;
  if (link.mode !== (appEnv === "production" ? "live" : "test")) return null;
  return attributePaymentLink(link);
}
