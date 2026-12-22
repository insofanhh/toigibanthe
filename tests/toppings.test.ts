import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { type Dish, effectivePrice } from "../src/lib/domain";
import {
  addLine,
  restoreCart,
  linePrice,
  orderInput,
  roomFor,
  lineKey,
  quoteFor,
} from "../src/lib/cart";
import { productSchema, checkoutSchema } from "../src/lib/validation";
import { toppingTotal, toppingKey, menuQuantities } from "../src/lib/toppings";
const dish = {
  menuId: "A",
  price: 69000,
  stock: 30,
  chefId: "C",
  meal: "lunch",
  serviceDate: "2026-12-22",
} as Dish;
const beef = { id: randomUUID(), name: "Bò thêm", price: 15000 },
  egg = { id: randomUUID(), name: "Trứng", price: 5000 };
const list = [beef, egg],
  plain = addLine([], dish, 1, "plain"),
  mixed = addLine(plain, dish, 1, "custom", list);
test("T01/T05/T06 · canonical choices and correct unit prices", () => {
  assert.equal(plain.length, 1);
  assert.equal(mixed.length, 2);
  assert.equal(
    mixed.reduce((sum, l) => sum + l.quantity * linePrice(l), 0),
    158000,
  );
  const merged = addLine(mixed, dish, 1, "duplicate", [egg, beef]);
  assert.equal(merged.length, 2);
  assert.equal(merged[1].quantity * linePrice(merged[1]), 178000);
  assert.equal(merged[0].groupId, merged[1].groupId);
  assert.deepEqual(
    orderInput(merged[1]).toppingIds,
    list.map((t) => t.id).sort(),
  );
  assert.equal(
    quoteFor(mixed[0], [
      { ...orderInput(mixed[1]), price: 89000 },
      { ...orderInput(mixed[0]), price: 69000 },
    ])?.price,
    69000,
  );
});
test("T07/T08/T14 · edit, merge, split delivery groups and restore old carts", () => {
  const edited = addLine(mixed, dish, 2, "unused", [egg], "custom");
  assert.equal(lineKey(edited[1]), "custom");
  assert.equal(edited[1].quantity, 2);
  assert.equal(edited[0].quantity, 1);
  const merge = addLine(edited, dish, 2, "unused", [], "custom");
  assert.equal(merge.length, 1);
  assert.equal(merge[0].quantity, 3);
  const scheduled = addLine(
    mixed,
    { ...dish, deliverySlotId: "X", mode: "PREORDER" },
    1,
    "future",
    list,
  );
  assert.equal(scheduled[2].groupId, "future");
  assert.deepEqual(
    restoreCart(JSON.parse(JSON.stringify(scheduled))),
    scheduled,
  );
  const old = restoreCart([{ dish, groupId: "", quantity: 1 }]);
  assert.equal(linePrice(old[0]), 69000);
  assert.deepEqual(orderInput(old[0]).toppingIds, []);
});
test("T03 · names, limit, prices and duplicate topping IDs", () => {
  const schema = productSchema.shape.toppings;
  for (const price of [-1, 0.1, 500001, "", null])
    assert.equal(schema.safeParse([{ name: "A", price }]).success, false);
  for (const name of ["  ", "x".repeat(61)])
    assert.equal(schema.safeParse([{ name, price: 0 }]).success, false);
  assert.equal(
    schema.safeParse([beef, { name: "  BÒ   THÊM ", price: 0 }]).success,
    false,
  );
  assert.equal(
    schema.safeParse([beef, { ...beef, name: "Khác" }]).success,
    false,
  );
  assert.equal(
    schema.safeParse(
      Array.from({ length: 11 }, (_, i) => ({ name: String(i), price: 0 })),
    ).success,
    false,
  );
  assert.equal(
    schema.parse([{ name: "  Rau   thêm ", price: 0 }])?.[0].name,
    "Rau thêm",
  );
});
test("T10/T11/T12 · reject invalid inputs, aggregate quantities, strip client price", () => {
  const schema = checkoutSchema.shape.items,
    items = mixed.map(orderInput);
  assert.equal(menuQuantities(items).get("A"), 2);
  assert.equal(roomFor(mixed, dish), 28);
  assert.equal(addLine(mixed, dish, 29, "overflow", list), mixed);
  for (const bad of [
    [items[0], { ...items[1], quantity: 30 }],
    [items[0], { ...items[1], lineId: "plain" }],
    [
      items[1],
      {
        ...items[1],
        lineId: "other",
        toppingIds: [...items[1].toppingIds].reverse(),
      },
    ],
    [{ ...items[1], toppingIds: [beef.id, beef.id] }],
  ])
    assert.equal(schema.safeParse(bad).success, false);
  assert.deepEqual(schema.parse([{ ...items[0], price: 1 }]), [items[0]]);
  assert.notEqual(
    toppingKey(list),
    toppingKey([{ ...beef, name: "Khác" }, egg]),
  );
});
test("T13 · sale only applies to the base", () => {
  assert.equal(
    effectivePrice(79000, 69000, true) +
      toppingTotal([...list, { ...egg, price: 0 }]),
    89000,
  );
});
