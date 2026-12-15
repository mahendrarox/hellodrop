/**
 * Payment-link validation (pure; safe in server and browser bundles).
 *
 * Approved destination: https://buy.stripe.com/test_<id> (test mode) or
 * https://buy.stripe.com/<id> (live mode), id alphanumeric, single path
 * segment, no credentials, default port. Anything else is invalid.
 * Fail closed: a link is usable only when it is AFFIRMATIVELY proven.
 */
export type PaymentMode = "test" | "live";
export type AppEnv = "staging" | "production";

const PATH_RE = /^\/(test_)?([A-Za-z0-9]+)$/;

/** Parse an approved payment link, or null when it is not one. */
export function parsePaymentLink(input: unknown): { mode: PaymentMode; url: URL } | null {
  if (typeof input !== "string" || input === "" || /[\s\\]/.test(input)) return null;
  if (!/^https:\/\/buy\.stripe\.com(?=[/?#]|$)/.test(input)) return null;
  // Validate the RAW path structure first, independent of WHATWG
  // normalization: "https://buy.stripe.com/extra/../test_abc" would parse to
  // "/test_abc". Exactly one plain segment; no dot segments (literal or
  // percent-encoded), no encoding, no backslashes.
  const rawPath = input.slice("https://buy.stripe.com".length).split(/[?#]/, 1)[0];
  if (!PATH_RE.test(rawPath)) return null;
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.hostname !== "buy.stripe.com") return null;
  if (url.username || url.password || url.port) return null;
  const m = PATH_RE.exec(url.pathname);
  if (!m || url.pathname !== rawPath) return null;
  return { mode: m[1] ? "test" : "live", url };
}

/** Exactly "staging" | "production", otherwise null (never defaults). */
export function parseAppEnv(marker: unknown): AppEnv | null {
  return marker === "staging" || marker === "production" ? marker : null;
}

/** Mode a payment link must have in each environment. */
export function requiredModeFor(env: AppEnv): PaymentMode {
  return env === "staging" ? "test" : "live";
}

/** The approved link for this environment, or null (checkout disabled). */
export function paymentLinkFor(input: unknown, marker: unknown): URL | null {
  const env = parseAppEnv(marker);
  if (!env) return null;
  const parsed = parsePaymentLink(input);
  if (!parsed || parsed.mode !== requiredModeFor(env)) return null;
  return parsed.url;
}

export const ATTRIBUTION_KEY = "client_reference_id";
export const ATTRIBUTION_VALUE = "hellodrop-site";

function isAttributionParam(raw: string): boolean {
  const key = raw.split("=", 1)[0];
  try {
    return decodeURIComponent(key.replace(/\+/g, " ")) === ATTRIBUTION_KEY;
  } catch {
    return key === ATTRIBUTION_KEY;
  }
}

/**
 * Site attribution WITHOUT reserialization: every unrelated query parameter
 * (order, duplicates, percent/plus encoding, empty values) is kept byte for
 * byte as configured. Only existing client_reference_id parameters are
 * removed, and exactly one is appended. Fragment kept as written.
 */
export function attributePaymentUrl(link: URL): string {
  const raw = link.search.startsWith("?") ? link.search.slice(1) : link.search;
  const kept = raw.split("&").filter((p) => p !== "" && !isAttributionParam(p));
  kept.push(`${ATTRIBUTION_KEY}=${ATTRIBUTION_VALUE}`);
  return `${link.origin}${link.pathname}?${kept.join("&")}${link.hash}`;
}

/**
 * Browser host binding: the page may offer checkout only on a host that
 * belongs to its declared environment. Unknown hosts get nothing.
 */
const HOSTS: Record<AppEnv, (h: string) => boolean> = {
  production: (h) => h === "www.hellodrop.ai" || h === "hellodrop.ai" || h === "studio.hellodrop.ai",
  staging: (h) =>
    h === "staging.hellodrop.ai" || h === "localhost" || h === "127.0.0.1" || /^[a-z0-9-]+\.vercel\.app$/.test(h),
};

export function hostMatchesEnv(host: unknown, marker: unknown): boolean {
  const env = parseAppEnv(marker);
  return !!env && typeof host === "string" && HOSTS[env](host.toLowerCase());
}
