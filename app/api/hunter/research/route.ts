import { createHash, timingSafeEqual } from "node:crypto";
import { resolveEnv } from "../../../../lib/env/guards";
import { fixtureProvider } from "../../../../lib/hunter/research/fixture-provider";
import { createLimiter, readTarget, runResearch, selectProvider } from "../../../../lib/hunter/research/run";

export const dynamic = "force-dynamic";
const limiter = createLimiter(Number(process.env.HUNTER_RESEARCH_MAX_PER_HOUR) || 6, 60 * 60_000, Number(process.env.HUNTER_RESEARCH_MAX_CONCURRENT) || 1);
const digest = (s: string) => createHash("sha256").update(s).digest();

/** Operator-only: the shared HUNTER_OPERATOR_TOKEN is a server env var; unset means everyone is refused. */
function operatorId(req: Request): string | null {
  const expected = process.env.HUNTER_OPERATOR_TOKEN;
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!expected || !given) return null;
  return timingSafeEqual(digest(given), digest(expected)) ? digest(expected).toString("hex").slice(0, 12) : null;
}
const json = (b: unknown, status = 200) => Response.json(b, { status, headers: { "cache-control": "no-store" } });

/** Read-only research. Creates no Drop, sends nothing, publishes nothing. Usage is logged without secrets. */
export async function POST(req: Request) {
  const op = operatorId(req);
  if (!op) return json({ state: "rejected", runId: "", message: "Operator sign-in required." }, 401);
  const input = readTarget(await req.json().catch(() => null));
  if (!input) return json({ state: "rejected", runId: "", message: "Restaurant name, city and state are required." }, 400);
  const gate = limiter.take(op, Date.now());
  if (gate !== "ok") return json({ state: "rejected", runId: input.runId, message: gate === "busy" ? "A research run is already in progress." : "Research limit reached; try again later." }, 429);
  try {
    const provider = selectProvider(process.env, fixtureProvider);
    const res = await runResearch(input, { provider, env: resolveEnv(), signal: req.signal });
    console.log(JSON.stringify({ hunterResearch: res.state, mode: res.state === "ok" ? res.mode : undefined, usage: res.state === "ok" ? res.usage : undefined }));
    return json(res);
  } finally { limiter.release(op); }
}
