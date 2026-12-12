/**
 * Issue #171 - the shared backing a store transaction runs against. Two store instances (two browser tabs) that
 * share one backing serialize every transaction through its lock: each one re-reads the persisted state, validates,
 * writes, and only then releases the lock. The in-memory backing is the test double; the browser backing uses the
 * Web Locks API plus localStorage. Neither is production payment safety: that needs an atomic server-side database
 * transaction (a gated step), and customer-controlled browser storage is never authoritative payment evidence.
 */
export interface SharedBacking {
  read(): string | null;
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

/** localStorage for the data, the Web Locks API for the cross-tab lock (an in-page mutex where it is unavailable). */
export class BrowserBacking implements SharedBacking {
  private mutex = new Mutex();
  constructor(private key: string) {}
  read(): string | null { try { return localStorage.getItem(this.key); } catch { return null; } }
  write(raw: string): void { localStorage.setItem(this.key, raw); }
  lock<T>(fn: () => T): Promise<T> {
    const locks = typeof navigator !== "undefined" ? (navigator as Navigator & { locks?: LockManager }).locks : undefined;
    const inPage = () => this.mutex.run(fn);
    return locks ? locks.request(`${this.key}.lock`, () => inPage()) : inPage();
  }
}
