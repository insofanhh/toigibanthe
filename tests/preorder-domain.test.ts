import assert from "node:assert/strict";
import { test } from "node:test";
import {
  catalogLabel,
  menuOptionMode,
  regularDish,
} from "../src/lib/menu-availability";
import { addLine, cartGroups, restoreCart, maxPortions } from "../src/lib/cart";
import { orderTiming, earliestAction } from "../src/lib/order-timing";
import type { Dish } from "../src/lib/domain";
import type { MenuOption } from "../src/lib/preorder-domain";
import {
  hourlyDeliveryWindows,
  deliverySlotAvailable,
} from "../src/lib/preorder-domain";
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
test("preorder until the meal opens today, including overnight rollover and opt-out", () => {
  const opens = "2026-10-07T02:00:00Z",
    cutoff = "2026-10-07T04:00:00Z";
  const mode = (now: string, enabled = true) =>
    scheduleMode("2026-10-07", opens, cutoff, enabled, new Date(now));
  assert.equal(mode("2026-10-06T05:00:00Z"), "PREORDER");
  assert.equal(mode("2026-10-06T05:00:00Z", false), null);
  assert.equal(mode("2026-10-06T17:00:00Z"), "PREORDER");
  assert.equal(mode("2026-10-06T17:00:00Z", false), "WAITING");
  assert.equal(mode("2026-10-07T01:59:59.999Z"), "PREORDER");
  assert.equal(mode(opens, false), "REGULAR");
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

test("live choices hide sold-out/full slots, preserve overnight meals, and keep preorders until actual opening", () => {
  const option: MenuOption = {
    menuId: "one",
    meal: "breakfast",
    price: 25000,
    originalPrice: 25000,
    stock: 3,
    serviceDate: "2026-10-07",
    opensAt: "2026-10-06T23:00:00Z",
    cutoffAt: "2026-10-07T01:00:00Z",
    mode: "PREORDER",
    scheduleId: "schedule",
    slots: [
      {
        id: "slot",
        startsAt: "2026-10-07T00:00:00Z",
        endsAt: "2026-10-07T00:30:00Z",
        capacity: 3,
        remaining: 1,
        enabled: true,
      },
    ],
  };
  assert.equal(
    menuOptionMode(option, new Date("2026-10-06T12:00:00Z")),
    "PREORDER",
  );
  assert.equal(
    menuOptionMode(option, new Date("2026-10-06T17:00:00Z")),
    "PREORDER",
  );
  assert.equal(
    menuOptionMode(
      { ...option, mode: "WAITING" },
      new Date("2026-10-06T18:00:00Z"),
    ),
    "WAITING",
  );
  assert.equal(
    menuOptionMode({ ...option, slots: [] }, new Date("2026-10-06T18:00:00Z")),
    null,
  );
  assert.equal(
    catalogLabel([option], "2026-10-07").preorderLabel,
    "Đặt trước · Hôm nay",
  );
  assert.equal(
    catalogLabel(
      [option, { ...option, serviceDate: "2026-10-08" }],
      "2026-10-07",
    ).preorderLabel,
    "Đặt trước",
  );
  assert.equal(
    menuOptionMode(option, new Date("2026-10-06T23:00:00Z")),
    "REGULAR",
  );
  assert.equal(
    menuOptionMode({ ...option, slots: [] }, new Date("2026-10-07T00:00:00Z")),
    "REGULAR",
  );
  assert.equal(
    menuOptionMode({ ...option, stock: 0 }, new Date("2026-10-06T12:00:00Z")),
    null,
  );
  assert.equal(
    menuOptionMode(
      { ...option, slots: option.slots.map((s) => ({ ...s, remaining: 0 })) },
      new Date("2026-10-06T12:00:00Z"),
    ),
    null,
  );
  const overnight = {
    ...option,
    scheduleId: undefined,
    serviceDate: "2026-10-06",
    meal: "late" as const,
    cutoffAt: "2026-10-06T18:00:00Z",
  };
  assert.equal(
    menuOptionMode(overnight, new Date("2026-10-06T17:30:00Z")),
    "REGULAR",
  );
  assert.equal(
    menuOptionMode(overnight, new Date("2026-10-06T18:00:00Z")),
    null,
  );
  assert.equal(
    catalogLabel([option, { ...option, mode: "REGULAR" }]).action,
    "Thêm vào giỏ",
  );
});

test("normal cart selects an open meal, strips old windows and never selects tomorrow", () => {
  const now = new Date("2026-10-07T03:00:00Z");
  const base: MenuOption = {
    menuId: "today",
    meal: "lunch",
    price: 40000,
    originalPrice: 40000,
    stock: 3,
    serviceDate: "2026-10-07",
    opensAt: "2026-10-07T02:00:00Z",
    cutoffAt: "2026-10-07T05:00:00Z",
    scheduleId: "schedule",
    mode: "REGULAR",
    slots: [],
  };
  const tomorrow: MenuOption = {
    ...base,
    menuId: "tomorrow",
    serviceDate: "2026-10-08",
    opensAt: "2026-10-08T02:00:00Z",
    cutoffAt: "2026-10-08T05:00:00Z",
    mode: "PREORDER",
  };
  const dish = {
    options: [tomorrow, base],
    deliverySlotId: "old",
    deliveryStartsAt: "old",
    deliveryEndsAt: "old",
  } as Dish;
  const result = regularDish(dish, now)!;
  assert.equal(result.menuId, "today");
  assert.equal(result.deliverySlotId, undefined);
  assert.equal(result.deliveryStartsAt, undefined);
  assert.equal(result.options, undefined);
  const legacy = { ...base };
  delete legacy.scheduleId;
  delete legacy.opensAt;
  const legacyResult = regularDish(
    {
      ...dish,
      scheduleId: "tomorrow",
      opensAt: tomorrow.opensAt,
      options: [legacy, tomorrow],
    },
    now,
  )!;
  assert.equal(
    legacyResult.scheduleId,
    undefined,
    "today's menu never inherits tomorrow's schedule",
  );
  assert.equal(legacyResult.opensAt, undefined);
  assert.equal(regularDish(legacyResult, now)!.menuId, "today");
  assert.equal(regularDish({ ...dish, options: [tomorrow] }, now), null);
  assert.equal(
    regularDish({ ...dish, options: [{ ...base, stock: 0 }] }, now),
    null,
  );
  assert.equal(
    regularDish(
      { ...dish, options: [{ ...base, opensAt: "2026-10-07T04:00:00Z" }] },
      now,
    ),
    null,
  );
});

test("automatic hourly windows stop exactly at cutoff, including short last window and midnight", () => {
  const windows = hourlyDeliveryWindows(
    "2026-10-06T23:00:00Z",
    "2026-10-07T01:30:00Z",
  );
  assert.deepEqual(windows, [
    {
      startsAt: "2026-10-06T23:00:00.000Z",
      endsAt: "2026-10-07T00:00:00.000Z",
    },
    {
      startsAt: "2026-10-07T00:00:00.000Z",
      endsAt: "2026-10-07T01:00:00.000Z",
    },
    {
      startsAt: "2026-10-07T01:00:00.000Z",
      endsAt: "2026-10-07T01:30:00.000Z",
    },
  ]);
  assert.equal(
    hourlyDeliveryWindows("2026-10-07T00:00:00Z", "2026-10-07T00:00:00Z")
      .length,
    0,
  );
  const slot = {
    id: "auto",
    ...windows[0],
    capacity: 0,
    remaining: 0,
    automatic: true,
    enabled: true,
  };
  assert.equal(
    deliverySlotAvailable(slot, Date.parse("2026-10-06T23:30:00Z")),
    true,
  );
  assert.equal(
    deliverySlotAvailable(slot, Date.parse("2026-10-07T00:00:00Z")),
    false,
  );
});

test("cart keeps today, tomorrow, separate time slots and kitchens independent", () => {
  const today = {
    chefId: "a",
    serviceDate: "2026-12-22",
    meal: "lunch",
    menuId: "today",
    mode: "REGULAR",
    stock: 40,
  } as Dish;
  const tomorrow = {
    ...today,
    serviceDate: "2026-12-23",
    mode: "PREORDER",
    menuId: "tomorrow",
    deliverySlotId: "13",
  } as Dish;
  let cart = addLine([], today, 1, "now");
  cart = addLine(cart, tomorrow, 1, "later");
  cart = addLine(cart, { ...tomorrow, deliverySlotId: "14" }, 1, "other-slot");
  cart = addLine(
    cart,
    { ...today, chefId: "b", menuId: "second" },
    1,
    "other-chef",
  );
  cart = addLine(cart, today, 1, "unused");
  cart = addLine(cart, { ...today, menuId: "side" }, 1, "unused");
  const groups = cartGroups(cart);
  assert.equal(groups.size, 4);
  assert.deepEqual(
    groups.get("now")?.map((l) => l.quantity),
    [2, 1],
  );
  assert.equal(groups.get("later")?.[0].quantity, 1);
  assert.equal(addLine(cart, today, 29, "unused"), cart);
  assert.equal(maxPortions(2), 2);
  assert.equal(maxPortions(45), 30);
  const saved = restoreCart([{ dish: today, quantity: 31, groupId: "" }]);
  assert.equal(saved[0].quantity, 30);
  assert.equal(saved[0].groupId, "legacy");
});
test("preorder gates cooking, dispatch and delivery separately, respecting opening and explicit consent", () => {
  const order = {
    was_preorder: 1,
    delivery_starts_at: "2026-12-23 06:00:00",
    scheduled_opens_at: "2026-12-23 02:00:00",
    prep_minutes: 25,
    route_duration_seconds: 600,
  };
  const starts = Date.parse("2026-12-23T06:00:00Z");
  const opens = starts - 4 * 3600000;
  assert.equal(earliestAction(order, "PREPARING"), starts - 35 * 60000);
  assert.equal(earliestAction(order, "DELIVERING"), starts - 10 * 60000);
  assert.equal(earliestAction(order, "DELIVERED"), starts);
  assert.equal(earliestAction(order, "ACCEPTED"), 0);
  assert.equal(earliestAction({ ...order, was_preorder: 0 }, "DELIVERED"), 0);
  assert.equal(
    orderTiming({ ...order, prep_minutes: null, route_duration_seconds: null })
      ?.PREPARING,
    starts - 40 * 60000,
  );
  for (const action of ["PREPARING", "DELIVERING", "DELIVERED"]) {
    assert.equal(earliestAction({ ...order, early_allowed: 1 }, action), opens);
    assert.equal(
      earliestAction(
        { ...order, delivery_starts_at: order.scheduled_opens_at },
        action,
      ),
      opens,
    );
  }
});
