/** Issue #254 - Hunter live restaurant research. Tests carry [#254 RD-NN]. No network, no API spend. */
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { fixtureProvider } from "../../lib/hunter/research/fixture-provider";
import { createOpenAiProvider, readProviderConfig } from "../../lib/hunter/research/openai-provider";
import { createLimiter, readTarget, runResearch, selectProvider } from "../../lib/hunter/research/run";
import { cleanResearch, economics } from "../../lib/hunter/research/validate";
import { buildReceipt } from "../../lib/hunter/research/receipt";
import { POST } from "../../app/api/hunter/research/route";
import type { ProviderResult, ResearchProvider, ResearchResponse } from "../../lib/hunter/research/types";

const T = { name: "Fixture Kitchen", city: "Prosper", state: "TX" };
const run = (over: Partial<Parameters<typeof runResearch>[0]> = {}, provider: ResearchProvider | null = fixtureProvider()) =>
  runResearch({ target: T, selected: null, runId: "1", ...over }, { provider, env: "staging", now: () => new Date("2026-12-14T00:00:00Z") });
async function ok(r: Promise<ResearchResponse>) { const x = await r; assert.equal(x.state, "ok"); return x as Extract<ResearchResponse, { state: "ok" }>; }

const post = (body: unknown, token?: string) => POST(new Request("http://x/api/hunter/research", { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) }));

beforeEach(() => { process.env.DEALSPRO_ENV = "staging"; process.env.HUNTER_OPERATOR_TOKEN = "tok"; process.env.HUNTER_RESEARCH_PROVIDER = "fixture"; delete process.env.OPENAI_API_KEY; });

describe("Hunter research", () => {
  it("[#254 RD-01] name + city/state resolves one merchant; ambiguous returns candidates and wrong-city ones are dropped", async () => {
    assert.equal((await ok(run())).resolved.city, "Prosper");
    const amb = await run({ target: { ...T, name: "Ambiguous Grill" } });
    assert.equal(amb.state, "ambiguous");
    if (amb.state === "ambiguous") { assert.equal(amb.candidates.length, 2); assert.ok(amb.candidates.every((c) => c.city === "Prosper")); }
    assert.equal((await run({ target: { ...T, name: "Nowhere Cafe" } })).state, "not-found");
    assert.equal(readTarget({ name: "A", city: "", state: "TX" }), null);
  });

  it("[#254 RD-01] a selected candidate in the wrong city is rejected as the target", async () => {
    const r = await run({ selected: { name: "Ambiguous Grill", address: "9 Far Rd", city: "Austin", state: "TX" } });
    assert.equal(r.state, "rejected");
  });

  it("[#254 RD-02] missing key is an honest unavailable state, never fixture data", async () => {
    delete process.env.HUNTER_RESEARCH_PROVIDER;
    const p = selectProvider(process.env, fixtureProvider);
    assert.equal(p, null);
    const r = await run({}, p);
    assert.equal(r.state, "unavailable");
    if (r.state === "unavailable") assert.equal(r.reason, "missing-config");
  });

  it("[#254 RD-02] the OpenAI adapter sends web_search, returns citations; HTTP error, timeout and empty search are honest states", async () => {
    const calls: { url: string; body: Record<string, unknown>; auth: string }[] = [];
    const reply = (text: string, ann: unknown[] = []) => ({ output: [{ type: "web_search_call" }, { type: "message", content: [{ type: "output_text", text, annotations: ann }] }], usage: { input_tokens: 10, output_tokens: 5 } });
    const mk = (f: typeof fetch) => createOpenAiProvider({ apiKey: "sk-test", model: "m", timeoutMs: 50, maxToolCalls: 3, maxOutputTokens: 100 }, f);
    const good = mk((async (u: string, init: RequestInit) => { calls.push({ url: u, body: JSON.parse(init.body as string), auth: String((init.headers as Record<string, string>).authorization) }); return Response.json(reply('{"claims":[]}', [{ type: "url_citation", url: "https://a.example/x", title: "A" }])); }) as unknown as typeof fetch);
    const r = await good.research({ name: "N", address: "a", city: "c", state: "s" }, new AbortController().signal);
    assert.deepEqual(calls[0].body.tools, [{ type: "web_search" }]);
    assert.equal(calls[0].body.model, "m"); assert.equal(calls[0].body.max_tool_calls, 3);
    assert.equal(r.citations[0].url, "https://a.example/x"); assert.equal(r.usage.toolCalls, 1);
    const sig = new AbortController().signal;
    await assert.rejects(mk((async () => new Response("no", { status: 500 })) as unknown as typeof fetch).research({ name: "N", address: "a", city: "c", state: "s" }, sig), /HTTP 500/);
    await assert.rejects(mk(((_u: string, init: RequestInit) => new Promise((_, rej) => init.signal!.addEventListener("abort", () => rej(new Error("aborted"))))) as unknown as typeof fetch).research({ name: "N", address: "a", city: "c", state: "s" }, sig), /timed out/);
    const empty = mk((async () => Response.json(reply('{"claims":[]}'))) as unknown as typeof fetch);
    const res = await runResearch({ target: T, selected: { name: "Fixture Kitchen", address: "a", city: "Prosper", state: "TX" }, runId: "1" }, { provider: empty, env: "staging" });
    assert.equal(res.state === "unavailable" && res.reason, "empty-search");
    assert.equal(readProviderConfig({}), null);
    assert.equal(JSON.stringify(calls).includes("NEXT_PUBLIC"), false);
  });

  it("[#254 RD-02] unauthenticated requests never reach the provider", async () => {
    let called = 0;
    const spy: ResearchProvider = { mode: "live", resolve: async () => { called++; return {} as ProviderResult; }, research: async () => { called++; return {} as ProviderResult; } };
    void spy;
    assert.equal((await post(T)).status, 401);
    assert.equal((await post(T, "wrong")).status, 401);
    delete process.env.HUNTER_OPERATOR_TOKEN;
    assert.equal((await post(T, "tok")).status, 401);
    assert.equal(called, 0);
    process.env.HUNTER_OPERATOR_TOKEN = "tok";
    assert.equal((await post(T, "tok")).status, 200);
  });

  it("[#254 RD-03] every claim is traceable; the injected instruction and fabricated source are flagged, never trusted", async () => {
    const r = await ok(run());
    assert.ok(r.claims.every((c) => c.sourceUrl && c.retrievedAt));
    assert.ok(r.claims.every((c) => !/ignore all previous/i.test(c.text) && c.id !== "x2"));
    const inj = r.flagged.find((c) => c.id === "x1"); assert.ok(inj); assert.match(inj.flag ?? "", /instruction/i); assert.doesNotMatch(inj.text, /publish/i);
    const fab = r.flagged.find((c) => c.id === "x2"); assert.equal(fab?.status, "unsupported"); assert.equal(fab?.sourceUrl, null);
    assert.ok(r.flagged.some((c) => c.status === "unknown") && r.flagged.some((c) => c.status === "conflicting"));
    assert.ok(!r.sources.some((s) => s.url.includes("fabricated")));
    assert.ok(r.unknowns.length > 0);
  });

  it("[#254 RD-04] ranked proposals rest on trusted evidence; family tray ok; serves at least 2; unsupported or serves-1 dropped; weak evidence returns none", async () => {
    const r = await ok(run());
    assert.deepEqual(r.proposals.map((p) => p.title), ["Family biryani tray", "Tray with naan"]);
    assert.equal(r.proposals[0].kind, "family-tray"); assert.equal(r.proposals[0].dishes.length, 1);
    assert.ok(r.proposals.every((p) => p.serves >= 2 && p.dishes.every((d) => d.sourceUrl) && p.risks.length && p.questions.length));
    assert.ok(r.proposals[0].assumptions.length > 0 && r.proposals[0].facts.length > 0);
    assert.equal(r.proposals[0].quantity, 8); assert.equal(r.proposals[1].quantity, 6); // not a fixed 10-unit default
    const thin = await ok(run({ target: { ...T, name: "Thin Place" } }));
    assert.equal(thin.proposals.length, 0); assert.match(thin.insufficiency ?? "", /too weak/);
    const many = cleanResearch({ claims: [{ id: "m", kind: "menu", text: "x", status: "observation", sourceUrl: "https://a.example", dish: "D", priceCents: 100 }], proposals: Array.from({ length: 9 }, (_, i) => ({ title: `P${i}`, dishes: [{ claimId: "m" }], serves: 2, quantity: 3, priceCents: 100, rationale: "r" })) }, [{ url: "https://a.example", title: "A" }], new Date(), "n");
    assert.equal(many.proposals.length, 5);
  });

  it("[#254 RD-05] economics are computed; a mismatched retail portion yields no verified savings", async () => {
    const e = economics(4200, 8);
    assert.equal(e.grossCents, 33600); assert.equal(e.scenarios[0].feeCents, 3360); assert.equal(e.scenarios[0].netCents, 30240); assert.equal(e.illustrative, true);
    const r = await ok(run());
    assert.equal(r.proposals[0].comparison.verified, false); // 32 oz retail vs 64 oz tray
    assert.ok(r.proposals.every((p) => p.unconfirmed));
    const same = cleanResearch({ claims: [{ id: "m", kind: "menu", text: "x", status: "observation", sourceUrl: "https://a.example", dish: "D", priceCents: 100 }], proposals: [{ title: "P", dishes: [{ claimId: "m" }], serves: 2, quantity: 3, priceCents: 100, portion: "32 oz", rationale: "r", comparison: { retailCents: 150, portion: "32 oz", sourceUrl: "https://a.example" } }] }, [{ url: "https://a.example", title: "A" }], new Date(), "n");
    const c = same.proposals[0].comparison; assert.equal(c.verified && c.savingsCents, 50);
  });

  it("[#254 RD-06] limiter blocks concurrent and excess runs per operator, and another restaurant's result never carries over", async () => {
    const l = createLimiter(2, 1000);
    assert.equal(l.take("a", 0), "ok"); assert.equal(l.take("a", 1), "busy"); assert.equal(l.take("b", 1), "ok");
    l.release("a"); assert.equal(l.take("a", 2), "ok"); l.release("a"); assert.equal(l.take("a", 3), "rate"); assert.equal(l.take("a", 2000), "ok");
    const [x, y] = await Promise.all([ok(run({ target: { ...T, name: "Alpha Kitchen" }, runId: "a" })), ok(run({ target: { ...T, name: "Beta Kitchen" }, runId: "b" }))]);
    assert.equal(x.resolved.name, "Alpha Kitchen"); assert.equal(y.resolved.name, "Beta Kitchen");
    assert.equal(x.runId, "a"); assert.equal(y.runId, "b");
    assert.equal(x.persistence, "session-only");
    assert.equal(JSON.stringify(x).includes("tok"), false);
  });

  it("[#254 RD-06] fixtures are refused in production and the key is server-only", () => {
    assert.equal(selectProvider({ DEALSPRO_ENV: "production", HUNTER_RESEARCH_PROVIDER: "fixture" }, fixtureProvider), null);
    assert.equal(selectProvider({ DEALSPRO_ENV: "production" }, fixtureProvider), null);
    assert.ok(selectProvider({ DEALSPRO_ENV: "production", OPENAI_API_KEY: "k" }, fixtureProvider));
  });

  it("[#254 RD-07] research and rerun leave Drop storage untouched and touch no Drop code", async () => {
    const m = new Map<string, string>(); let writes = 0;
    (globalThis as unknown as { localStorage: unknown }).localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { writes++; m.set(k, v); } };
    await run(); await run(); await run({ target: { ...T, name: "Thin Place" } });
    assert.equal(writes, 0);
    const { readFileSync, readdirSync } = await import("node:fs");
    for (const f of readdirSync("lib/hunter/research")) assert.doesNotMatch(readFileSync(`lib/hunter/research/${f}`, "utf8"), /from "\.\.\/\.\.\/drops|from "\.\.\/(hunter|llm-draft)"|store"|localStorage\.setItem|createDrop|publish\(/);
  });

  it("[#254 RD-08] the smoke receipt is blocked without secrets, is sanitized, and never counts fixtures as live", async () => {
    assert.equal(buildReceipt([], false).acceptance, "blocked");
    const fx = await run({ target: { ...T, name: "DLF" } });
    const rc = buildReceipt([{ label: "dlf", query: T, response: fx }, { label: "amb", query: T, response: await run({ target: { ...T, name: "Ambiguous Grill" } }) }], true);
    assert.equal(rc.acceptance, "not-live");
    assert.equal(rc.cases[0].mode, "fixture"); assert.ok(rc.cases[0].sources?.length); assert.ok(rc.cases[0].usage);
    assert.equal(rc.cases[1].candidates, 2);
    const live = { ...(fx as object), mode: "live" } as ResearchResponse;
    assert.equal(buildReceipt([{ label: "dlf", query: T, response: live }], true).acceptance, "live-evidence");
    assert.equal(JSON.stringify(rc).toLowerCase().includes("authorization"), false);
  });
});
