// Browser-safe. Match the original input before any URL parser can normalize it.
export function paymentMode(url?: string) {
  if (!url) return "off";
  if (/[^!-~]|\\/.test(url)) return "invalid";
  const match = /^https:\/\/buy\.stripe\.com\/(test_)?[a-zA-Z0-9]+(?:\?[^#]*)?$/.exec(url);
  if (!match) return "invalid";
  const params = new URL(url).searchParams;
  if (params.has("client_reference_id")) return "invalid"; // reserved for site attribution
  return match[1] ? "test" : "live";
}

export function paymentLink(input?: string, marker?: string) {
  const mode = paymentMode(input);
  return (marker === "staging" && mode === "test") ||
    (marker === "production" && mode === "live") ? input : null;
}

// A production bundle accidentally served on a preview alias must not take money.
export function checkoutMarker(marker: string | undefined, host: string) {
  const production = ["hellodrop.ai", "www.hellodrop.ai", "studio.hellodrop.ai"].includes(host);
  return marker === (production ? "production" : "staging") ? marker : undefined;
}
