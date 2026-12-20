import assert from "node:assert/strict";
import { test } from "node:test";
import {
  nextServiceDate,
  shiftServiceDate,
  scheduleMode,
} from "../src/lib/preorder-domain";

test("tomorrow uses Vietnam calendar, including year/month transitions", () => {
  assert.equal(nextServiceDate(new Date("2026-12-31T16:59:59Z")), "2027-01-01");
  assert.equal(nextServiceDate(new Date("2026-12-31T17:00:00Z")), "2027-01-02");
  assert.equal(shiftServiceDate("2028-02-28", 1), "2028-02-29");
});
test("tomorrow only, waiting after midnight, exact opening/cutoff boundaries", () => {
  const opens = "2026-10-07T02:00:00Z",
    cutoff = "2026-10-07T04:00:00Z";
  const mode = (now: string, enabled = true) =>
    scheduleMode("2026-10-07", opens, cutoff, enabled, new Date(now));
  assert.equal(mode("2026-10-06T05:00:00Z"), "PREORDER");
  assert.equal(mode("2026-10-06T05:00:00Z", false), null);
  assert.equal(mode("2026-10-06T17:00:00Z"), "WAITING");
  assert.equal(mode(opens), "REGULAR");
  assert.equal(mode(cutoff), null);
  assert.equal(
    scheduleMode(
      "2026-10-08",
      opens,
      cutoff,
      true,
      new Date("2026-10-06T05:00:00Z"),
    ),
    null,
  );
});
