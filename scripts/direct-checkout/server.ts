import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { buyerApi, type BuyerStore } from "../../lib/commerce/direct-checkout";

export async function startBuyer(store: BuyerStore) {
  const api = buyerApi(store);
  const files = new Map([
    ["/", ["text/html; charset=utf-8", "scripts/direct-checkout/buyer.html"]],
    ["/buyer.js", ["text/javascript; charset=utf-8", "scripts/direct-checkout/buyer.js"]],
    ["/buyer.css", ["text/css", "scripts/direct-checkout/buyer.css"]],
    ["/tray.webp", ["image/webp", "public/feed-preview/biryani.webp"]]
  ]);
  const host = "127.0.0.1";
  let origin = "";
  const server = createServer((req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy",
      "default-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'; object-src 'none'");
    if (!origin || req.headers.host !== new URL(origin).host) {
      res.writeHead(403).end();
      return;
    }
    const file = files.get(req.url ?? "");
    if (file && req.method === "GET") {
      try {
        const body = readFileSync(file[1]);
        res.writeHead(200, { "Content-Type": file[0] }).end(body);
      } catch { res.writeHead(503).end(); }
      return;
    }
    void api(req, res, origin).catch(() => res.destroy());
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, host, resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing loopback address");
  origin = "http://" + host + ":" + address.port;
  return { origin, close: () => new Promise<void>(resolve => server.close(() => resolve())) };
}
