import type { EnvLike } from "../env/guards";
import { readLaunchSettings } from "../env/launch-settings";

/** Validate the configured destination, retaining the original URL byte-for-byte. */
export function paymentLink(input: unknown): string | null {
  if (typeof input !== "string" || !/^https:\/\/[^/\\\s?#]/i.test(input) || /[\s\\]/.test(input)) return null;
  try {
    const url = new URL(input);
    return url.protocol === "https:" && !url.username && !url.password ? input : null;
  } catch { return null; }
}

const ATTRIBUTION = "client_reference_id=hellodrop-site";

/** Preserve all other raw parameters and the fragment; remove even an
 * encoded spelling of client_reference_id before adding our one value. */
export function attributedLink(href: string): string {
  const hash = href.indexOf("#");
  let base = hash < 0 ? href : href.slice(0, hash);
  const tail = hash < 0 ? "" : href.slice(hash);
  const q = base.indexOf("?");
  if (q >= 0) {
    const kept = base.slice(q + 1).split("&").filter((p) => {
      if (!p) return false;
      try { return decodeURIComponent(p.split("=")[0].replace(/\+/g, " ")) !== "client_reference_id"; }
      catch { return true; }
    });
    base = base.slice(0, q) + (kept.length ? "?" + kept.join("&") : "");
  }
  const sep = !base.includes("?") ? "?" : /[?&]$/.test(base) ? "" : "&";
  return `${base}${sep}${ATTRIBUTION}${tail}`;
}

/** Sole authority on whether the legacy checkout href may be disclosed.
 * A Payment Link cannot enforce owner identity; owner_only must deny it.
 * This is not a reservation or a Stripe checkout engine.
 */
export function legacyClaimHref(env: EnvLike): string | null {
  const { livePayments, claimsPaused } = readLaunchSettings(env);
  if (livePayments !== "on" || claimsPaused) return null;
  const url = paymentLink(env.NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL);
  return url ? attributedLink(url) : null;
}
