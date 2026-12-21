import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { Client, type ClientConfig } from "pg";
import { assertStartupSafety, type EnvLike } from "../env/guards";
import { fixturePhone, type Offer } from "./direct-checkout";

export type PreviewOffer = Offer & {
  version: string; description: string; includes: string[]; allergens: string[];
};
type Config = { origin: string; secret: string; secure: boolean; db: ClientConfig };

// No request value can enable the route, select a database or name a run.
export function previewConfig(env: EnvLike): Config | null {
  if (env.HELLODROP_SHARED_HOLDS !== "on" || env.LIVE_PAYMENTS !== "off" ||
      env.CLAIMS_PAUSED !== "off" || env.HELLODROP_ALLOW_SMS !== "false") return null;
  const secret = env.HELLODROP_PREVIEW_SIGNING_KEY;
  if (!secret || !/^[a-f0-9]{64}$/.test(secret)) return null;
  try {
    const { environment, supabaseRef, smsLive } = assertStartupSafety(env);
    if (environment !== "staging" || smsLive) return null;
    const socket = env.HELLODROP_PREVIEW_SOCKET;
    if (!env.VERCEL && !env.VERCEL_ENV && supabaseRef === "local:127.0.0.1" &&
        socket && /^\/tmp\/hd-preview-[A-Za-z0-9]{6}$/.test(socket) && /^\d{4,5}$/.test(env.PORT ?? "")) {
      return { origin: "http://127.0.0.1:" + env.PORT, secret, secure: false,
        db: { database:"postgres", host:socket, user:"hd_preview_buyer", port:5432, ssl:false } };
    }
    const host = env.HELLODROP_PREVIEW_POOLER;
    const password = env.HELLODROP_PREVIEW_DB_PASSWORD;
    const url = env.VERCEL_URL;
    if (socket || env.VERCEL !== "1" || env.VERCEL_ENV !== "preview" ||
        !url || !/^hellodrop-staging-[a-z0-9-]+-dealspros-projects\.vercel\.app$/.test(url) ||
        !host || !/^aws-[0-9]+-us-west-2\.pooler\.supabase\.com$/.test(host) ||
        !password || password.length < 24 || env.HELLODROP_STAGING_SUPABASE_REF !== supabaseRef)
      return null;
    return { origin: "https://" + url, secret, secure: true,
      db: { database:"postgres", host, port:6543, user:"hd_preview_buyer." + supabaseRef,
        password, ssl:{ rejectUnauthorized:true } } };
  } catch { return null; }
}

type Hold = { phone: string; units: number; version: string };
export async function queryOffer(config: ClientConfig, browser: string, hold?: Hold): Promise<PreviewOffer | null> {
  const db = new Client({ ...config, connectionTimeoutMillis:4000, query_timeout:6500 });
  db.on("error", () => { /* no database diagnostics in a public response */ });
  try {
    await db.connect();
    const result = hold
      ? await db.query("select hd_inventory.preview_hold($1,$2,$3,$4) offer",
          [browser,hold.phone,hold.units,hold.version])
      : await db.query("select hd_inventory.preview_offer($1) offer",[browser]);
    return result.rows[0]?.offer ?? null;
  } finally { await db.end(); }
}

function reply(code: number, body: unknown, cookie?: string) {
  const headers = new Headers({ "Cache-Control":"private, no-store", "Vary":"Cookie" });
  if (cookie) headers.set("Set-Cookie", cookie);
  return Response.json(body, { status:code, headers });
}

async function readHold(req: Request): Promise<Hold | undefined> {
  if (req.headers.get("content-type") !== "application/json" || !req.body) return;
  const reader = req.body.getReader();
  let size = 0, text = "";
  const decoder = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if ((size += value.length) > 512) { await reader.cancel(); return; }
    text += decoder.decode(value,{stream:true});
  }
  const data = JSON.parse(text + decoder.decode());
  if (!data || Object.keys(data).sort().join() !== "phone,units,version" ||
      typeof data.version !== "string" || !/^[a-f0-9-]{36}$/.test(data.version) ||
      !Number.isInteger(data.units) || data.units<1 || data.units>4) return;
  const phone = fixturePhone(data.phone);
  if (phone) return { phone, units:data.units, version:data.version };
}

export async function previewRequest(req: Request, env: EnvLike, query = queryOffer) {
  const config = previewConfig(env);
  if (!config) return reply(404,{error:"off"});
  const post = req.method === "POST";
  if ((!post && req.method !== "GET") || new URL(req.url).search ||
      req.headers.get("host") !== new URL(config.origin).host ||
      (post && req.headers.get("origin") !== config.origin)) return reply(403,{error:"origin"});
  const name = config.secure ? "__Host-hdPreview" : "hdPreviewLocal";
  const sign = (nonce: string) => createHmac("sha256",config.secret)
    .update(config.origin + "/" + nonce).digest("hex");
  const cookies = (req.headers.get("cookie") ?? "").split(/;\s*/).filter(x=>x.startsWith(name+"="));
  const pair = cookies.length === 1 && /^([a-f0-9]{64})\.([a-f0-9]{64})$/.exec(cookies[0].slice(name.length+1));
  let nonce, cookie;
  if (pair && timingSafeEqual(Buffer.from(pair[2]),Buffer.from(sign(pair[1])))) nonce = pair[1];
  else {
    if (post) return reply(403,{error:"refresh"});
    nonce = randomBytes(32).toString("hex");
    cookie = name+"="+nonce+"."+sign(nonce)+"; Path=/; HttpOnly; SameSite=Strict"+(config.secure?"; Secure":"");
  }
  let hold;
  if (post) {
    hold = await readHold(req).catch(()=>undefined);
    if (!hold) return reply(400,{error:"input"});
  }
  try {
    const result = await query(config.db,createHash("sha256").update(nonce).digest("hex"),hold);
    return result ? reply(200,result,cookie) : reply(409,{error:"unavailable"});
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "Checkout already open for this number") return reply(409,{error:"wait"});
    if (message === "Reservation rate limited") return reply(429,{error:"rate"});
    if (message === "No free units" || message === "Phone limit exceeded") return reply(409,{error:"limit"});
    return reply(503,{error:"unavailable"});
  }
}
