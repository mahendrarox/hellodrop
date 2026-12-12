/**
 * Issue #171 - the shared backing a store transaction runs against. Two store instances (two browser tabs) that
 * share one backing serialize every transaction through its lock: each one re-reads the persisted state, validates,
 * writes, and only then releases the lock. The in-memory backing is the test double; the browser backing uses the
 * Web Locks API plus localStorage. Neither is production payment safety: that needs an atomic server-side database
 * transaction (a gated step), and customer-controlled browser storage is never authoritative payment evidence.
 */
export interface SharedBacking {
  /** The persisted bytes, or null when nothing was ever saved. THROWS when the bytes cannot be read: never reported as empty. */
  read(): string | null;
  /** True when this backing cannot serialize transactions across instances (no cross-tab lock): the store then refuses every write. */
  unavailable?(): boolean;
  write(raw: string): void;
  /** Runs fn while holding the cross-instance lock; fn's result is returned and a throw releases the lock. */
  lock<T>(fn: () => T): Promise<T>;
}

/** Serializes callbacks one at a time, in arrival order. */
class Mutex {
  private tail: Promise<unknown> = Promise.resolve();
  run<T>(fn: () => T): Promise<T> {
    const next = this.tail.then(() => fn(), () => fn());
    this.tail = next.catch(() => undefined);
    return next;
  }
}

export class MemoryBacking implements SharedBacking {
  private raw: string | null = null;
  private mutex = new Mutex();
  read(): string | null { return this.raw; }
  write(raw: string): void { this.raw = raw; }
  lock<T>(fn: () => T): Promise<T> { return this.mutex.run(fn); }
}

/**
 * localStorage for the data, the Web Locks API for the cross-tab lock. Where the lock primitive is missing there is NO
 * in-page-mutex fallback (that would race across tabs): the backing reports itself unavailable and the store refuses writes.
 */
export class BrowserBacking implements SharedBacking {
  private mutex = new Mutex();
  private storage: Pick<Storage, "getItem" | "setItem">;
  private locks: LockManager | null | undefined;
  constructor(private key: string, deps: { storage?: Pick<Storage, "getItem" | "setItem">; locks?: LockManager | null } = {}) {
    this.storage = deps.storage ?? localStorage;
    this.locks = "locks" in deps ? deps.locks : typeof navigator !== "undefined" ? (navigator as Navigator & { locks?: LockManager }).locks : undefined;
  }
  unavailable(): boolean { return !this.locks; }
  read(): string | null { return this.storage.getItem(this.key); }
  write(raw: string): void { this.storage.setItem(this.key, raw); }
  lock<T>(fn: () => T): Promise<T> {
    const locks = this.locks;
    if (!locks) return Promise.reject(new Error("backing_unavailable"));
    return locks.request(`${this.key}.lock`, () => this.mutex.run(fn));
  }
}
