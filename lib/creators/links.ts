// DealsPro d5dcf4d lib/attribution/tag.ts. Reject malformed and repeated
// channel labels instead of combining them. A channel never creates credit.
const TAG_RE = /^[a-z0-9_-]{1,64}$/;
export function normalizeTag(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const folded = raw.trim().toLowerCase();
  return TAG_RE.test(folded) ? folded : null;
}
export function handle(value: unknown) {
  const name = normalizeTag(value);
  if (!name || !/^[a-z0-9_]{3,24}$/.test(name)) throw new Error("Invalid creator handle");
  return name;
}
export function kit(name: string, slug: string, keyword: string) {
  const page = "/@" + handle(name);
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || !/^[A-Z]{3,10}$/.test(keyword))
    throw new Error("Invalid share kit");
  return {
    page,
    drop: page + "/" + slug,
    keyword,
    caption: "Paid partnership with HelloDrop. Comment " + keyword + " for the link.",
    dm: "Paid partnership with HelloDrop. Check the Drop for current availability.",
  };
}
// From DealsPro app/admin/drops/share-panel.tsx. A copy is never a visit.
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
