import test from "node:test";
import assert from "node:assert/strict";
import { GET } from "../../app/api/legacy-claim/route";
import { END } from "../e2e/fixtures/instants";

test("[#353 RD-01] enabled link disclosed only before the independent cutoff", async t => {
  const old = process.env;
  const url = "https://pay.example.invalid/offer";
  process.env = {...old, LIVE_PAYMENTS:"on", CLAIMS_PAUSED:"off", NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL:url};
  try {
    let now = END-1;
    t.mock.method(Date, "now", () => now);
    for (now of [END-1,END,END+1,END+86400000,END+365*86400000]) {
      const r = GET();
      assert.match(r.headers.get("cache-control") ?? "",/no-store/);
      assert.equal(r.headers.get("x-hellodrop-server-ms"),String(now));
      assert.deepEqual(await r.json(), {href:now < END ? url+"?client_reference_id=hellodrop-site" : null});
    }
  } finally { process.env = old; }
});
