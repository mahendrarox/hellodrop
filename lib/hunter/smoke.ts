/** Issue #254 - smoke harness: runs research cases against a deployed server and renders a SANITIZED receipt (no token, no keys). */
import type { Report } from "./research";

export type SmokeCase = { label: string; name: string; cityState: string };
type Body = { state: string; message?: string; candidates?: { name: string; address: string }[]; report?: Report };

export async function runSmoke(baseUrl: string, token: string, cases: SmokeCase[], fetchImpl: typeof fetch = fetch): Promise<string> {
  const lines = ["# Hunter research smoke receipt", "", `Target: ${baseUrl}`, `Run at: ${new Date().toISOString()}`, ""];
  for (const c of cases) {
    lines.push(`## ${c.label}: ${c.name}, ${c.cityState}`);
    try {
      const res = await fetchImpl(`${baseUrl.replace(/\/$/, "")}/api/hunter/research`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ name: c.name, cityState: c.cityState, runId: "smoke", key: "smoke" }) });
      const b = (await res.json()) as Body;
      lines.push(`- state: ${b.state} (HTTP ${res.status})`);
      if (b.message) lines.push(`- message: ${b.message}`);
      if (b.candidates) lines.push(`- candidates: ${b.candidates.map((x) => `${x.name} (${x.address})`).join("; ")}`);
      if (b.report) {
        const r = b.report;
        lines.push(`- evidence: ${r.source === "live" ? "LIVE research" : "FIXTURE — not live, does not count as operational proof"}`);
        lines.push(`- resolved: ${r.merchant.name}, ${r.merchant.address}, ${r.merchant.city}, ${r.merchant.state}`);
        lines.push(`- ranked candidates: ${r.proposals.length}${r.insufficiency ? ` (${r.insufficiency})` : ""}`);
        for (const p of r.proposals) lines.push(`  - #${p.rank} ${p.title} — serves ${p.serves}, ${p.priceCents} cents × ${p.quantity}`);
        const urls = [...new Set(r.claims.filter((x) => x.trusted && x.sourceUrl).map((x) => x.sourceUrl))];
        lines.push(`- sources (${urls.length}): ${urls.join(", ")}`);
        lines.push(`- unavailable/unsupported claims: ${r.claims.filter((x) => !x.trusted).length}`);
        lines.push(`- usage: ${r.usage.map((u) => `${u.provider}/${u.model} searches=${u.toolCalls} in=${u.inputTokens} out=${u.outputTokens}`).join("; ")}`);
      }
    } catch { lines.push("- state: request failed (no response)"); }
    lines.push("");
  }
  return lines.join("\n").split(token).join("[redacted]");
}
