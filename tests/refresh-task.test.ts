import test from "node:test";
import assert from "node:assert/strict";
import { RefreshTask } from "../src/lib/refresh-task";
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
test("focus and polling share a pending refresh, while changes queue a single latest read", async () => {
  const first = deferred();
  let calls = 0;
  const task = new RefreshTask(async () => {
    calls++;
    if (calls === 1) await first.promise;
  });
  const run = task.run();
  await Promise.resolve();
  for (let i = 0; i < 15; i++) assert.equal(task.run(), run);
  assert.equal(calls, 1);
  for (let i = 0; i < 15; i++) assert.equal(task.run(true), run);
  first.resolve();
  await run;
  assert.equal(calls, 2);
  await task.run();
  assert.equal(calls, 3);
});
test("an explicit session refresh after sign-in still runs if a guest read was already in progress", async () => {
  const first = deferred();
  let signedIn = false,
    reads = 0,
    actor = "";
  const task = new RefreshTask(async () => {
    const user = signedIn ? "buyer" : "guest";
    reads++;
    if (reads === 1) await first.promise;
    actor = user;
  });
  const background = task.run();
  await Promise.resolve();
  signedIn = true;
  const login = task.run(true);
  first.resolve();
  await login;
  await background;
  assert.equal(actor, "buyer");
  assert.equal(reads, 2);
});
test("failures release the shared request and preserve a queued refresh", async () => {
  let calls = 0;
  const first = deferred();
  const task = new RefreshTask(async () => {
    calls++;
    if (calls === 1) {
      await first.promise;
      throw new Error("offline");
    }
  });
  const run = task.run();
  await Promise.resolve();
  task.run(true);
  first.resolve();
  await run;
  assert.equal(calls, 2);
  const failed = new RefreshTask(async () => {
    throw new Error("offline");
  });
  await assert.rejects(failed.run(), /offline/);
  await assert.rejects(failed.run(), /offline/);
});
