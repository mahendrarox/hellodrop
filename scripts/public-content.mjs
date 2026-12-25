import assert from "node:assert/strict";

const integration = ["sk_live_", "STRIPE_SECRET_KEY", "supabase.co", "api.stripe.com", "twilio"];
const realKey = /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}|\bwhsec_[A-Za-z0-9]{16,}/;
const forbidden = ["fuzzy's", "fuzzys-taco", "Get Drop Alerts", "Text STOP to opt out", "Reply STOP", "Msg & data rates", "hd-droplist-phone", "hd-reminder-phone"];

export function checkPublicContent(body, source, names) {
  // An assertion on the text itself can include the complete file in an error.
  assert.ok(!realKey.test(body), "Key-shaped value in " + source);
  const normalized = body.replaceAll("&amp;", "&").replace(/&(?:apos|#39|#x27);/gi, "'").replaceAll("’", "'").toLowerCase();
  const serverMap = source.startsWith(".next/server/") && source.endsWith(".js.map");
  for (const word of [...names, ...forbidden, ...(serverMap ? [] : integration)]) {
    assert.ok(!normalized.includes(word.toLowerCase()), "Unexpected word " + word + " in " + source);
  }
  assert.ok(!/<input\b[^>]*type=["\x27]tel/i.test(normalized), "Phone field in " + source);
}
