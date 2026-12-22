import test from "node:test";
import assert from "node:assert/strict";
import { isRetryableRead, retryRead } from "../src/lib/db-read-retry";
import { rows, exec } from "../src/lib/db";

test("standalone SELECT and report CTEs can reconnect, locking reads and writes cannot", () => {
  for (const sql of [
    "SELECT * FROM orders WHERE user_id=?",
    "WITH report AS (SELECT id FROM orders) SELECT * FROM report",
    "SELECT 1;",
  ])
    assert.equal(isRetryableRead(sql), true, sql);
  for (const sql of [
    "SELECT * FROM orders FOR UPDATE",
    "SELECT * FROM orders FOR SHARE",
    "SELECT id FROM orders LOCK IN SHARE MODE",
    "UPDATE orders SET status=?",
    "WITH changed AS (SELECT 1) DELETE FROM orders",
    "SELECT 1; DELETE FROM orders",
    "SELECT GET_LOCK('order',1)",
    "SELECT @x:=1",
    "SELECT 1 INTO OUTFILE '/tmp/output'",
  ])
    assert.equal(isRetryableRead(sql), false, sql);
});
test("connection loss retries once, while permissions, SQL errors and prolonged outages surface", async () => {
  let attempts = 0,
    waits = 0;
  const lost = Object.assign(new Error("Connection lost"), {
    code: "PROTOCOL_CONNECTION_LOST",
  });
  assert.equal(
    await retryRead(
      async () => {
        attempts++;
        if (attempts === 1) throw lost;
        return 42;
      },
      true,
      async () => {
        waits++;
      },
    ),
    42,
  );
  assert.equal(attempts, 2);
  assert.equal(waits, 1);
  attempts = 0;
  await assert.rejects(
    retryRead(
      async () => {
        attempts++;
        throw lost;
      },
      true,
      async () => {},
    ),
    (e) => e === lost,
  );
  assert.equal(attempts, 2);
  for (const code of [
    "ER_ACCESS_DENIED_ERROR",
    "ER_BAD_DB_ERROR",
    "ER_PARSE_ERROR",
    "ER_LOCK_DEADLOCK",
  ]) {
    attempts = 0;
    await assert.rejects(
      retryRead(
        async () => {
          attempts++;
          throw Object.assign(new Error(code), { code });
        },
        true,
        async () => {},
      ),
    );
    assert.equal(attempts, 1);
  }
});
test("rows reconnects only through the shared pool, and transactions/writes are never replayed", async () => {
  const state = globalThis as unknown as { mysqlPool?: unknown };
  const original = state.mysqlPool;
  const originalURL = process.env.DATABASE_URL;
  process.env.DATABASE_URL ||= "mysql://fixture@127.0.0.1/fixture";
  let attempts = 0;
  const lost = Object.assign(new Error("Connection lost"), {
    code: "PROTOCOL_CONNECTION_LOST",
  });
  const fake = {
    query: async () => {
      attempts++;
      if (attempts === 1) throw lost;
      return [[{ value: 42 }], []];
    },
  };
  state.mysqlPool = fake;
  try {
    assert.deepEqual(await rows("SELECT 42 value"), [{ value: 42 }]);
    assert.equal(attempts, 2);
    attempts = 0;
    await assert.rejects(
      rows("SELECT * FROM orders FOR UPDATE"),
      (e) => e === lost,
    );
    assert.equal(attempts, 1);
    attempts = 0;
    await assert.rejects(
      exec("UPDATE orders SET status='COMPLETED'"),
      (e) => e === lost,
    );
    assert.equal(attempts, 1);
    attempts = 0;
    const connection = {
      query: async () => {
        attempts++;
        throw lost;
      },
    } as unknown as Parameters<typeof rows>[2];
    await assert.rejects(rows("SELECT 1", [], connection), (e) => e === lost);
    assert.equal(attempts, 1);
  } finally {
    state.mysqlPool = original;
    if (originalURL === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = originalURL;
  }
});
