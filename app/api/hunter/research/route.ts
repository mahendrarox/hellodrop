import { handleResearch, makeLimiter, type RunLog } from "../../../../lib/hunter/research-service";
import { selectProvider } from "../../../../lib/hunter/research-provider";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const num = (v: string | undefined, d: number) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : d; };
// Defaults: one run at a time and 5 per minute per operator. The env knobs exist so CI can run tests in parallel.
const limiter = makeLimiter(Date.now, num(process.env.HUNTER_RATE_PER_MINUTE, 5), num(process.env.HUNTER_MAX_CONCURRENT, 1));
/** Run state and usage only: no secrets, no private data. Session-only; durable storage is a documented follow-up. */
const runs: RunLog[] = [];
const log = (r: RunLog) => { runs.push(r); if (runs.length > 200) runs.shift(); console.log(`[hunter-research] ${JSON.stringify(r)}`); };

/** POST: operator-only research. Read-only with respect to Drops. */
export async function POST(req: Request) {
  let body: unknown;
  try { body = await req.json(); } catch { body = {}; }
  const env = process.env;
  const out = await handleResearch({ headers: req.headers, body }, { env: { operatorToken: env.HUNTER_OPERATOR_TOKEN, envName: env.DEALSPRO_ENV ?? "" }, provider: selectProvider(env), limiter, log });
  return Response.json(out.body, { status: out.status, headers: { "cache-control": "no-store" } });
}
