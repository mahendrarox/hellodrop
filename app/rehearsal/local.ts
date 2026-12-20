import type { PGlite } from "@electric-sql/pglite";
import { initialize, type Selection } from "../../lib/rehearsal/engine";

async function unpack(file: string) {
  const response = await fetch("/rehearsal-runtime/" + file + ".gzip.bin");
  if (!response.ok || !response.body) throw new Error("download");
  return new Response(response.body.pipeThrough(new DecompressionStream("gzip")));
}

async function runtime() {
  if (typeof DecompressionStream === "undefined") return {};
  const [wasmModule, fsBundle] = await Promise.all([
    unpack("pglite.wasm")
      .then((r) => r.arrayBuffer())
      .then((bytes) => WebAssembly.compile(bytes)),
    unpack("pglite.data").then((r) => r.blob()),
  ]);
  return { wasmModule, fsBundle };
}

// Only one writer per browser. Never fall back to a second, unsynced copy.
export async function connect(
  schema: string,
  ready: (db: PGlite) => void,
  stop: Promise<void>,
  offer?: Selection | true,
) {
  const modulePath = "/rehearsal-runtime/index.js";
  const [{ PGlite }, options] = await Promise.all([
    import(/* webpackIgnore: true */ /* turbopackIgnore: true */ modulePath) as Promise<
      typeof import("@electric-sql/pglite")
    >,
    runtime(),
  ]);
  const name = offer === true ? "hd-demand-v1" : offer ? "hd-feed-v2-" + offer.id : "hd-rehearsal-v1";
  await navigator.locks.request(
    offer === true ? name : "hd-rehearsal-v1",
    { ifAvailable: true },
    async (lock) => {
      if (!lock) throw new Error("busy");
      const db = new PGlite("idb://" + name, options);
      try {
        await initialize(db, schema, offer);
        ready(db);
        await stop;
      } finally {
        await db.close();
      }
    },
  );
}
