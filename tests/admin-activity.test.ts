import assert from "node:assert/strict";
import test from "node:test";
import {
  activityBadge,
  matchingActivity,
  emptyActivity,
  pendingActivityCount,
} from "../src/lib/admin-activity-domain";
test("admin badge hides are controlled by count, caps visible value at 99+", () => {
  assert.deepEqual([1, 99, 100, 1001].map(activityBadge), [
    "+1",
    "+99",
    "99+",
    "99+",
  ]);
});
test("viewing a filtered list only acknowledges entities visible in that list", () => {
  const items = [
    { id: "one", entityId: "visible", revision: 1 },
    { id: "two", entityId: "hidden", revision: 2 },
  ];
  assert.deepEqual(matchingActivity(items, ["visible", "visible"]), [items[0]]);
  assert.deepEqual(matchingActivity(items, []), []);
  assert.equal(items.length, 2);
});
test("activity groups and sessions have independent default state", () => {
  const one = emptyActivity(),
    two = emptyActivity();
  one.orders.count = 3;
  one.payments.items.push({ id: "one", entityId: "case", revision: 1 });
  assert.equal(two.orders.count, 0);
  assert.deepEqual(two.payments.items, []);
  assert.equal(one.payments.count, 0);
});
test("optimistic read preserves a newer update of the same case and arrivals in other cases", () => {
  const pending = [{ id: "one", entityId: "case", revision: 1 }];
  assert.equal(
    pendingActivityCount(
      { count: 1, version: 1, items: pending, nextCursor: null },
      pending,
    ),
    0,
  );
  assert.equal(
    pendingActivityCount(
      {
        count: 1,
        version: 2,
        items: [{ ...pending[0], revision: 2 }],
        nextCursor: null,
      },
      pending,
    ),
    1,
  );
  assert.equal(
    pendingActivityCount(
      {
        count: 2,
        version: 3,
        items: [...pending, { id: "two", entityId: "new-case", revision: 3 }],
        nextCursor: null,
      },
      pending,
    ),
    1,
  );
});
