export type LoadSnapshot<T = unknown> = {
  data: T | null;
  error: string;
  loading: boolean;
};

export const pendingLoad: LoadSnapshot = {
  data: null,
  error: "",
  loading: true,
};
export const disabledLoad: LoadSnapshot = {
  data: null,
  error: "",
  loading: false,
};

type Entry = {
  snapshot: LoadSnapshot;
  updatedAt: number;
  controller?: AbortController;
  promise?: Promise<void>;
  refreshFetcher?: (signal: AbortSignal) => Promise<unknown>;
};

/** In-memory cache owned by one app session, never shared across server requests. */
export class ClientLoadCache {
  private entries = new Map<string, Entry>();
  private listeners = new Map<string, Set<() => void>>();
  constructor(
    private maxAge = 120_000,
    private maxEntries = 80,
  ) {}

  read<T>(key: string | null): LoadSnapshot<T> {
    if (!key) return disabledLoad as LoadSnapshot<T>;
    const entry = this.entries.get(key);
    if (!entry) return pendingLoad as LoadSnapshot<T>;
    return entry.snapshot as LoadSnapshot<T>;
  }

  // Expiry requests revalidation; it must never remove already-visible data.
  isStale(key: string | null) {
    if (!key) return false;
    const entry = this.entries.get(key);
    return (
      !entry || (!entry.promise && Date.now() - entry.updatedAt > this.maxAge)
    );
  }

  subscribe(key: string | null, listener: () => void) {
    if (!key) return () => {};
    const listeners = this.listeners.get(key) || new Set();
    listeners.add(listener);
    this.listeners.set(key, listeners);
    return () => {
      listeners.delete(listener);
      if (!listeners.size) this.listeners.delete(key);
    };
  }

  private emit(key: string) {
    this.listeners.get(key)?.forEach((listener) => listener());
  }

  set<T>(key: string, data: T | null) {
    this.entries.get(key)?.controller?.abort();
    this.entries.set(key, {
      snapshot: { data, error: "", loading: false },
      updatedAt: Date.now(),
    });
    this.emit(key);
    this.prune();
  }

  load<T>(
    key: string,
    fetcher: (signal: AbortSignal) => Promise<T>,
    force = false,
  ) {
    const previous = this.entries.get(key);
    if (previous?.promise) {
      // Passive readers share the running request. A data change queues one
      // follow-up using the latest fetcher instead of cancelling useful work.
      if (force) previous.refreshFetcher = fetcher;
      return previous.promise;
    }
    const snapshot = this.read<T>(key);
    const controller = new AbortController();
    const entry: Entry = {
      snapshot: { data: snapshot.data, error: "", loading: true },
      updatedAt: Date.now(),
      controller,
    };
    this.entries.set(key, entry);
    const current = () =>
      this.entries.get(key) === entry && !controller.signal.aborted;
    entry.promise = Promise.resolve()
      .then(async () => {
        let next: ((signal: AbortSignal) => Promise<unknown>) | undefined =
          entry.refreshFetcher || fetcher;
        while (next && current()) {
          next = entry.refreshFetcher || next;
          entry.refreshFetcher = undefined;
          try {
            const data = await next(controller.signal);
            if (!current()) return;
            entry.snapshot = { data, error: "", loading: true };
          } catch (error) {
            if (!current()) return;
            entry.snapshot = {
              data: entry.snapshot.data,
              error: (error as Error).message,
              loading: true,
            };
          }
          next = entry.refreshFetcher;
          if (next) this.emit(key);
        }
      })
      .finally(() => {
        if (!current()) return;
        // A change can arrive between the last result and this settlement job.
        const queued = entry.refreshFetcher;
        entry.updatedAt = Date.now();
        entry.promise = undefined;
        entry.controller = undefined;
        entry.refreshFetcher = undefined;
        entry.snapshot = { ...entry.snapshot, loading: false };
        if (queued) return this.load(key, queued, true);
        this.emit(key);
        this.prune();
      });
    this.emit(key);
    return entry.promise;
  }

  clear() {
    this.entries.forEach((entry) => entry.controller?.abort());
    this.entries.clear();
    this.listeners.forEach((_, key) => this.emit(key));
  }
  invalidate(key: string) {
    this.entries.get(key)?.controller?.abort();
    this.entries.delete(key);
    this.emit(key);
  }

  private prune() {
    if (this.entries.size <= this.maxEntries) return;
    for (const [key, entry] of this.entries) {
      if (!entry.promise && !this.listeners.has(key)) this.entries.delete(key);
      if (this.entries.size <= this.maxEntries) break;
    }
  }
}
