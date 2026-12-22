import test from "node:test";
import assert from "node:assert/strict";
import {
  ClientLoadCache,
  disabledLoad,
  pendingLoad,
} from "../src/lib/client-load-cache";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

test("keeps loaded orders visible during refresh and navigation", async () => {
  const cache = new ClientLoadCache();
  const key = "chef:orders";
  const orders = { orders: [{ id: "paid-order" }] };
  await cache.load(key, async () => orders);
  const next = deferred<typeof orders>();
  const refresh = cache.load(key, () => next.promise, true);
  assert.equal(cache.read(key).data, orders);
  assert.equal(cache.read(key).loading, true);
  assert.equal(cache.read("chef:other-order").data, null);
  assert.equal(cache.read(null), disabledLoad);
  next.resolve({ orders: [] });
  await refresh;
  assert.deepEqual(cache.read(key).data, { orders: [] });
});

test("a change during a read waits for the latest refresh without cancelling the running read", async () => {
  const cache = new ClientLoadCache();
  const first = deferred<string>();
  let signal: AbortSignal | undefined;
  const old = cache.load("user-a:orders", (value) => {
    signal = value;
    return first.promise;
  });
  await Promise.resolve();
  const latest = cache.load("user-a:orders", async () => "updated", true);
  assert.equal(latest, old);
  assert.equal(signal?.aborted, false);
  first.resolve("old");
  await latest;
  assert.equal(cache.read("user-a:orders").data, "updated");
  assert.equal(cache.read("user-b:orders"), pendingLoad);
});

test("bursts join passive reads and keep only the latest queued fetcher", async () => {
  const cache = new ClientLoadCache();
  const first = deferred<string>();
  let requests = 0;
  const running = cache.load("orders", async () => {
    requests++;
    return first.promise;
  });
  await Promise.resolve();
  for (let i = 0; i < 12; i++) {
    assert.equal(
      cache.load("orders", async () => {
        requests++;
        return "passive";
      }),
      running,
    );
    assert.equal(
      cache.load(
        "orders",
        async () => {
          requests++;
          return "update-" + i;
        },
        true,
      ),
      running,
    );
  }
  assert.equal(requests, 1);
  first.resolve("initial");
  await running;
  assert.equal(requests, 2);
  assert.equal(cache.read("orders").data, "update-11");
  assert.equal(cache.read("orders").loading, false);
});

test("a queued refresh recovers a failed read, and session clearing cancels queued private work", async () => {
  const cache = new ClientLoadCache();
  const first = deferred<string>();
  const running = cache.load("orders", async () => {
    await first.promise;
    throw new Error("temporary");
  });
  await Promise.resolve();
  cache.load("orders", async () => "fresh", true);
  first.resolve("done");
  await running;
  assert.equal(cache.read("orders").data, "fresh");
  assert.equal(cache.read("orders").error, "");
  const other = deferred<string>();
  let queued = false;
  const privateRead = cache.load("private", () => other.promise);
  await Promise.resolve();
  cache.load(
    "private",
    async () => {
      queued = true;
      return "private";
    },
    true,
  );
  cache.clear();
  other.resolve("old");
  await privateRead;
  assert.equal(queued, false);
  assert.equal(cache.read("private").data, null);
});

test("session clearing aborts requests and prevents data from reappearing", async () => {
  const cache = new ClientLoadCache();
  const next = deferred<string>();
  let signal: AbortSignal | undefined;
  const loading = cache.load("private", (value) => {
    signal = value;
    return next.promise;
  });
  await Promise.resolve();
  cache.clear();
  assert.equal(signal?.aborted, true);
  next.resolve("private data");
  await loading;
  assert.equal(cache.read("private").data, null);
  assert.equal(new ClientLoadCache().read("private").data, null);
});

test("deduplicates concurrent readers and preserves data on refresh failure", async () => {
  const cache = new ClientLoadCache();
  const next = deferred<string>();
  let count = 0;
  const fetcher = () => {
    count++;
    return next.promise;
  };
  const a = cache.load("orders", fetcher);
  const b = cache.load("orders", fetcher);
  assert.equal(a, b);
  next.resolve("loaded");
  await a;
  assert.equal(count, 1);
  await cache.load(
    "orders",
    async () => {
      throw new Error("network error");
    },
    true,
  );
  assert.equal(cache.read("orders").data, "loaded");
  assert.equal(cache.read("orders").error, "network error");
  assert.equal(cache.read("orders").loading, false);
});

test("evicts unused entries and preserves stale data while revalidating", async () => {
  const cache = new ClientLoadCache(120_000, 2);
  const release = cache.subscribe("visible", () => {});
  for (const key of ["visible", "old", "new"]) cache.set(key, key);
  assert.equal(cache.read("visible").data, "visible");
  assert.equal(cache.read("old").data, null);
  release();
  const expired = new ClientLoadCache(-1);
  expired.set("catalog", "yesterday");
  assert.equal(expired.read("catalog").data, "yesterday");
  assert.equal(expired.isStale("catalog"), true);
  const next = deferred<string>();
  const loading = expired.load("catalog", () => next.promise);
  assert.equal(expired.read("catalog").data, "yesterday");
  assert.equal(expired.read("catalog").loading, true);
  next.resolve("today");
  await loading;
  assert.equal(expired.read("catalog").data, "today");
});
test("invalidating a dish discards its stale response without clearing other pages", async () => {
  const cache = new ClientLoadCache();
  cache.set("orders", "history");
  const next = deferred<string>();
  const request = cache.load("dish", () => next.promise);
  await Promise.resolve();
  cache.invalidate("dish");
  next.resolve("old menu");
  await request;
  assert.equal(cache.read("dish").data, null);
  assert.equal(cache.read("orders").data, "history");
});
