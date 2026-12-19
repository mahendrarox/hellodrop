import type { PGlite } from "@electric-sql/pglite";
import { initialize } from "../../lib/rehearsal/engine";

// Only one writer per browser. Never fall back to a second, unsynced copy.
export async function connect(schema: string, ready: (db: PGlite) => void, stop: Promise<void>, demand = false) {
  const modulePath = "/rehearsal-runtime/index.js";
  const { PGlite } = (await import(
    /* webpackIgnore: true */ /* turbopackIgnore: true */ modulePath
  )) as typeof import("@electric-sql/pglite");
  const name = demand ? "hd-demand-v1" : "hd-rehearsal-v1";
  await navigator.locks.request(name, { ifAvailable: true }, async (lock) => {
    if (!lock) throw new Error("busy");
    const db = new PGlite("idb://" + name);
    try {
      await initialize(db, schema, demand);
      ready(db);
      await stop;
    } finally {
      await db.close();
    }
  });
}
