/** DropList / reminder / local-alert signups (Issue #253).
 *  No database is configured yet, so records go to a JSON file on the server's disk
 *  (DROPLIST_STORE_FILE, default: the OS temp dir). LIMITATION: on serverless hosting
 *  that disk is not durable across deploys or instances. Success is only ever reported
 *  after the write has completed; a failed write is an error, never a fake success. */
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export const KINDS = ["droplist", "reminder", "alerts"] as const;
export type Kind = (typeof KINDS)[number];
export const AREAS = ["Dallas", "Farmers Branch", "Plano", "Frisco", "Irving", "Fort Worth"] as const;
export const DROP_ID = "fuzzys-taco-shop-drop-1";
export const PHONE_NOTICE = "Enter a valid 10-digit US mobile number.";
export const CONSENT_NOTICE = "Please check the box to agree before continuing.";

export type Signup = { kind: Kind; phone: string; scope: string; consentText: string; at: string };
type Db = { active: Record<string, Signup>; optedOut: Record<string, string> };

export function storeFile(): string {
  return process.env.DROPLIST_STORE_FILE || join(tmpdir(), "hellodrop-droplist.json");
}

/** Returns +1XXXXXXXXXX or null. */
export function normalizePhone(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const digits = input.replace(/[\s().-]/g, "");
  if (!/^\+?1?\d+$/.test(digits)) return null;
  const d = digits.replace(/^\+/, "");
  const ten = d.length === 11 && d[0] === "1" ? d.slice(1) : d.length === 10 ? d : null;
  if (!ten || !/^[2-9]\d{2}[2-9]\d{6}$/.test(ten)) return null;
  return "+1" + ten;
}

export function scopeFor(kind: Kind, area?: unknown): string | null {
  if (kind === "droplist") return "restaurant:fuzzys-taco-shop";
  if (kind === "reminder") return "drop:" + DROP_ID;
  return typeof area === "string" && (AREAS as readonly string[]).includes(area) ? "area:" + area : null;
}

let queue: Promise<unknown> = Promise.resolve();
const serial = <T,>(fn: () => Promise<T>): Promise<T> => {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
};

async function load(): Promise<Db> {
  try {
    const db = JSON.parse(await readFile(storeFile(), "utf8"));
    return { active: db.active ?? {}, optedOut: db.optedOut ?? {} };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { active: {}, optedOut: {} };
    throw e;
  }
}
async function save(db: Db) {
  const file = storeFile();
  await mkdir(dirname(file), { recursive: true });
  const tmp = file + "." + process.pid + ".tmp";
  await writeFile(tmp, JSON.stringify(db));
  await rename(tmp, file);
}

export const join_ = (s: Omit<Signup, "at">) => serial(async () => {
  const db = await load();
  db.active[s.kind + "|" + s.phone] = { ...s, at: new Date().toISOString() };
  await save(db);
});

export const optOut = (kind: Kind, phone: string) => serial(async () => {
  const db = await load();
  delete db.active[kind + "|" + phone];
  db.optedOut[kind + "|" + phone] = new Date().toISOString();
  await save(db);
});
