// Adapted from DealsPro d5dcf4d lib/legal/opt-in-copy.ts and lib/phone.ts.
// Draft copy for provider review. Keep the stored and visible disclosure identical.
export const disclosure =
  "Recurring automated marketing texts from HelloDrop about local Drops at the number provided. Consent is not a condition of purchase. Msg frequency varies. Msg & data rates may apply. Reply STOP to cancel, HELP for help. See Terms and Privacy Policy.";
export const checkoutLabel = "Join DropList. Hear about future Drops. Always free.";
export const prompt = "HelloDrop: reply YES to get texts about Drops. Reply STOP to cancel.";
export const passPrompt = "Reply YES for DropList texts.";
export const stoppedCopy = "Texts are off for this number. We'll email your pass.";
export const soldOutCopy = "Be the first to hear about their next Drop.";
export const passLabel = {
  off: "Join DropList",
  pending: "Reply YES to our text to join",
  confirmed: "You're on the DropList",
};
export const terms = "Terms",
  privacy = "Privacy Policy";
export function splitDisclosureForLinks(text = disclosure) {
  const linkPhrase = `${terms} and ${privacy}`;
  const idx = text.indexOf(linkPhrase);
  if (idx === -1) return { pre: text, between: "", post: "" };
  return { pre: text.slice(0, idx), between: " and ", post: text.slice(idx + linkPhrase.length) };
}

// Keep DealsPro's US normalization, reject its best-effort fallback. Only
// fictional 555-0100 through 0199 numbers can enter this candidate.
export function samplePhone(raw: string) {
  if (!/^\+?[0-9() .-]+$/.test(raw)) throw new Error("Invalid sample number");
  const digits = raw.replace(/\D/g, "");
  const phone = digits.length === 10 ? `+1${digits}` : `+${digits}`;
  if (!/^\+1[2-9]\d{2}55501\d\d$/.test(phone)) throw new Error("Synthetic numbers only");
  return phone;
}
