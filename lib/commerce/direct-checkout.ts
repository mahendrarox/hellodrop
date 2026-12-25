// #385 and #391. The isolated feed can opt in to Stripe test checkout.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

export interface Offer {
  name: string;
  seller: string;
  address: string;
  pickupStart: string;
  pickupEnd: string;
  zone: string;
  cents: number;
  free: number;
  limit: number;
  soldOut: boolean;
  own: { units: number; expiresAt: string; pending: boolean } | null;
}

export interface BuyerStore {
  read(browserHash: string): Promise<Offer | null>;
  reserve(browserHash: string, phone: string, units: number, requestId: string): Promise<void>;
}

export class Refusal extends Error {
  constructor(readonly code: "wait" | "limit" | "capacity" | "paused" | "retry" | "rate") {
    super(code);
  }
}

// The isolated adapter must never collect a customer's actual contact details.
export function fixturePhone(input: unknown) {
  if (typeof input !== "string" || !/^[+0-9(). -]{10,24}$/.test(input)) return;
  const digits = input.replace(/[(). -]/g, "");
  if (/^(?:\+?1)?20255501[0-9]{2}$/.test(digits)) return "+1" + digits.slice(-10);
}

async function parseInput(req: IncomingMessage) {
  if (req.headers["content-type"] !== "application/json") return;
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 512) return;
  }
  try {
    const data = JSON.parse(body);
    if (!data || Object.keys(data).sort().join() !== "phone,units") return;
    const phone = fixturePhone(data.phone);
    if (phone && Number.isInteger(data.units) && data.units >= 1 && data.units <= 4)
      return { phone, units: data.units as number };
  } catch { return; }
}

// A signed HttpOnly nonce is the only browser identity. It confers no phone ownership.
// Only the digest crosses the database boundary. Only a Pay or resume POST can return the Stripe redirect.
export function buyerApi(store: BuyerStore | {
  read(hash:string):Promise<Offer|null>;
  pay(hash:string,input?:{units:number;phone:string}):Promise<string>;
}) {
  const key = randomBytes(32);
  const sign = (nonce: string) => createHmac("sha256", key).update(nonce).digest("hex");
  return async function handle(req: IncomingMessage, res: ServerResponse, origin: string) {
    function send(status: number, value: unknown) {
      res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "private, no-store" });
      res.end(JSON.stringify(value));
    }
    const read = req.method === "GET" && req.url === "/offer";
    const resume = "pay" in store && req.url === "/resume";
    const reserve = req.method === "POST" && ("pay" in store ? resume || req.url === "/pay" : req.url === "/hold");
    if (!read && !reserve) return send(404, { error: "missing" });
    if (req.headers.host !== new URL(origin).host || (reserve && req.headers.origin !== origin))
      return send(403, { error: "origin" });

    const token = /(?:^|; *)hd_buyer=([a-f0-9]{64})\.([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie ?? "");
    let nonce: string;
    if (token && timingSafeEqual(Buffer.from(token[2]), Buffer.from(sign(token[1])))) {
      nonce = token[1];
    } else {
      if (!read) return send(403, { error: "refresh" });
      nonce = randomBytes(32).toString("hex");
      res.setHeader("Set-Cookie", "hd_buyer=" + nonce + "." + sign(nonce) + "; HttpOnly; SameSite=Strict; Path=/");
    }
    const hash = createHash("sha256").update(nonce).digest("hex");
    try {
      if (reserve) {
        if ("pay" in store && resume) return send(200,{redirect:await store.pay(hash)});
        const input = await parseInput(req);
        if (!input) return send(400, { error: "input" });
        if ("pay" in store) return send(200,{redirect:await store.pay(hash,input)});
        // One outstanding request per browser in this single-run server.
        const requestId = createHmac("sha256", key).update("hold:" + nonce).digest("hex").slice(0, 32);
        await store.reserve(hash, input.phone, input.units, requestId);
      }
      const offer = await store.read(hash);
      if (!offer || (reserve && !offer.own)) return send(409, { error: "paused" });
      return send(200, offer);
    } catch (err) {
      if (err instanceof Refusal) return send(err.code === "rate" ? 429 : 409, { error: err.code });
      return send(503, { error: "unavailable" });
    }
  };
}
