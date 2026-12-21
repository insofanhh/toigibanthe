import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { rows, exec, pool, sqlDate } from "../src/lib/db";
import { serviceDate, type Actor } from "../src/lib/domain";
import { nextServiceDate, shiftServiceDate } from "../src/lib/preorder-domain";
import { ensurePreorderSchema } from "../src/lib/preorder-schema";
import {
  chefSchedules,
  saveChefSchedule,
  preorderSettings,
  validateMenuDate,
  adminPreorderOverview,
} from "../src/lib/preorders";
import { saveMenu, saveMenus, setKitchen } from "../src/lib/manage";
import { feed } from "../src/lib/catalog";
import {
  createOrder,
  transition,
  getOrder,
  expireOrders,
  listOrders,
} from "../src/lib/orders";
import { ensureAutomaticDeliverySlots } from "../src/lib/automatic-delivery";
import { hourlyDeliveryWindows } from "../src/lib/preorder-domain";
import { receiveSePay } from "../src/lib/sepay-webhook";
import { generateWebhookKey, webhookKeyHash } from "../src/lib/sepay-config";
import { quoteOrder } from "../src/lib/quote";
import { getReorderOptions } from "../src/lib/reorder";

assert.ok(
  ["127.0.0.1", "localhost"].includes(
    new URL(process.env.DATABASE_URL!).hostname,
  ),
  "Only local fixture DB is allowed",
);
const suffix = randomUUID(),
  chefId = randomUUID(),
  productId = randomUUID(),
  product2 = randomUUID();
const actors = ["chef", "user", "user"].map((role, index): Actor => ({
  id: randomUUID(),
  name: `Preorder fixture ${index}`,
  email: `${suffix}-${index}@preorder.invalid`,
  phone: "0901234567",
  role: role as Actor["role"],
  active: 1,
}));
const [chef, user, user2] = actors;
const location = {
  lat: 10.7817,
  lng: 106.6809,
  address: "Địa chỉ thử nghiệm đặt trước",
};
const originalGoong = process.env.GOONG_API_KEY;
delete process.env.GOONG_API_KEY;
const [originalDelivery] = await rows<any>(
  "SELECT value FROM platform_settings WHERE id='delivery'",
);
const originalValue =
  typeof originalDelivery?.value === "string"
    ? originalDelivery.value
    : JSON.stringify(originalDelivery?.value);
let orderIds: string[] = [];
try {
  await ensurePreorderSchema();
  await exec(
    "INSERT INTO platform_settings VALUES ('delivery',?) ON DUPLICATE KEY UPDATE value=VALUES(value)",
    [JSON.stringify({ baseFee: 15000, perKm: 0 })],
  );
  for (const a of actors)
    await exec(
      "INSERT INTO users (id,name,email,password_hash,phone,role,active,created_at) VALUES (?,?,?,?,?,?,?,?)",
      [
        a.id,
        a.name,
        a.email,
        "fixture-no-login",
        a.phone,
        a.role,
        true,
        sqlDate(),
      ],
    );
  await exec(
    "INSERT INTO chefs (id,user_id,name,bio,address,area,lat,lng,status,bank_bin,bank_name,account_no,account_name,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    [
      chefId,
      chef.id,
      "Preorder fixture " + suffix,
      "Fixture only",
      location.address,
      "Fixture",
      location.lat,
      location.lng,
      "approved",
      "970436",
      "Vietcombank",
      "0000000000000",
      "FIXTURE ONLY",
      sqlDate(),
    ],
  );
  for (const id of [productId, product2])
    await exec(
      "INSERT INTO products (id,chef_id,name,description,price,image_url,created_at) VALUES (?,?,?,?,?,?,?)",
      [
        id,
        chefId,
        "Fixture meal " + id,
        "Fixture only",
        40000,
        "https://images.unsplash.com/photo-1511690743698-d9d85f2fbf38",
        sqlDate(),
      ],
    );
  const date = nextServiceDate();
  assert.throws(() => validateMenuDate(shiftServiceDate(date, 1)), /ngày mai/);
  const settings = await preorderSettings();
  await saveMenus(chef, {
    date,
    productId,
    meals: [
      { mealId: "breakfast", stock: 7, salePrice: null, enabled: true },
      { mealId: "lunch", stock: 5, salePrice: null, enabled: true },
    ],
  });
  await assert.rejects(
    () =>
      saveMenus(chef, {
        date,
        productId,
        meals: [
          { mealId: "breakfast", stock: 22, salePrice: null, enabled: true },
          { mealId: "lunch", stock: 5, salePrice: 40000, enabled: true },
        ],
      }),
    /Giá sale/,
  );
  const savedMeals = await rows<{ meal_id: string; stock: number }>(
    "SELECT meal_id,stock FROM daily_menu WHERE product_id=?",
    [productId],
  );
  assert.equal(savedMeals.length, 2);
  assert.equal(
    savedMeals.find((m) => m.meal_id === "breakfast")!.stock,
    7,
    "invalid second meal rolls back earlier updates",
  );
  assert.equal(
    savedMeals.find((m) => m.meal_id === "lunch")!.stock,
    5,
    "meal stocks remain independent",
  );
  await assert.rejects(() => saveMenus(chef, { date, productId, meals: [] }));
  await assert.rejects(() =>
    saveMenus(chef, {
      date,
      productId,
      meals: [
        { mealId: "lunch", stock: 5, salePrice: null, enabled: true },
        { mealId: "lunch", stock: 6, salePrice: null, enabled: true },
      ],
    }),
  );
  await saveMenus(chef, {
    date,
    productId,
    meals: [{ mealId: "lunch", stock: 5, salePrice: null, enabled: true }],
  });
  assert.equal(
    (
      await rows<{ stock: number }>(
        "SELECT stock FROM daily_menu WHERE product_id=? AND meal_id='breakfast'",
        [productId],
      )
    )[0].stock,
    7,
    "unselected meals are preserved",
  );
  for (const mealId of ["breakfast", "lunch"]) {
    if (mealId === "lunch")
      await saveMenu(chef, {
        date,
        productId: product2,
        mealId,
        stock: 3,
        salePrice: null,
        enabled: true,
      });
    await saveChefSchedule(chef, {
      date,
      mealId,
      state: "published",
      preorderEnabled: true,
    });
  }

  let catalog = await feed(location, { chefId, day: "tomorrow", limit: 1 });
  assert.equal(catalog.dishes.length, 1);
  assert.equal(catalog.hasMore, true);
  const pages = [
    ...catalog.dishes,
    ...(await feed(location, { chefId, day: "tomorrow", limit: 1, offset: 1 }))
      .dishes,
  ];
  assert.equal(
    new Set(pages.map((d) => d.id)).size,
    2,
    "pagination is by unique product",
  );
  const dish = pages.find((d) => d.id === productId)!;
  assert.equal(dish.options?.length, 2, "same dish merges both meals");
  assert.equal(dish.mode, "PREORDER");
  const breakfast = dish.options!.find((o) => o.meal === "breakfast")!,
    lunch = dish.options!.find((o) => o.meal === "lunch")!;
  assert.equal(
    (await feed(location, { chefId, day: "today" })).dishes.length,
    0,
  );
  for (const option of dish.options!) {
    assert.ok(option.slots.length > 0);
    assert.ok(option.slots.every((s) => s.automatic && s.capacity === 0));
    assert.deepEqual(
      option.slots.map((s) => ({ startsAt: s.startsAt, endsAt: s.endsAt })),
      hourlyDeliveryWindows(option.opensAt!, option.cutoffAt),
    );
  }
  const base = {
    items: [{ menuId: lunch.menuId, quantity: 1 }],
    ...location,
    recipient: user.name,
    phone: user.phone,
    idempotencyKey: randomUUID(),
    deliverySlotId: lunch.slots[0].id,
    serviceDate: date,
    expectedPreorder: true,
  };
  const quote = await quoteOrder(user, base);
  assert.equal(quote.total, 55000);
  assert.equal(quote.delivery?.serviceDate, date);
  await assert.rejects(
    () => quoteOrder(user, { ...base, deliverySlotId: undefined }),
    /khung giờ/,
  );
  await assert.rejects(
    () =>
      createOrder(user, { ...base, serviceDate: shiftServiceDate(date, 1) }),
    /Ngày phục vụ/,
  );
  await assert.rejects(
    () => createOrder(user, { ...base, deliverySlotId: breakfast.slots[0].id }),
    /Khung giao/,
  );
  await assert.rejects(
    () =>
      createOrder(user, {
        ...base,
        items: [
          { menuId: breakfast.menuId, quantity: 1 },
          { menuId: lunch.menuId, quantity: 1 },
        ],
      }),
    /khung|Giỏ/,
  );
  await saveMenu(chef, {
    date,
    productId,
    mealId: "lunch",
    stock: 1,
    salePrice: null,
    enabled: true,
  });
  const attempts = await Promise.allSettled([
    createOrder(user, base),
    createOrder(user2, { ...base, idempotencyKey: randomUUID() }),
  ]);
  const fulfilled = attempts.filter(
    (a): a is PromiseFulfilledResult<{ id: string }> =>
      a.status === "fulfilled",
  );
  assert.equal(
    fulfilled.length,
    1,
    "the last food serving cannot be oversold with automatic slots",
  );
  const orderId = fulfilled[0].value.id;
  orderIds.push(orderId);
  const winner =
    (await getOrder(orderId, chef)).user_id === user.id ? user : user2;
  assert.equal((await getOrder(orderId, winner)).was_preorder, 1);
  await transition(chef, orderId, "ACCEPTED");
  await assert.rejects(
    () => transition(chef, orderId, "PREPARING"),
    /Chưa đến giờ/,
  );
  await transition(winner, orderId, "CANCELLED", "Fixture cancellation");
  assert.equal(
    (await getOrder(orderId, winner)).payment_status,
    "REFUND_PENDING",
  );
  assert.equal(
    (
      await rows<any>("SELECT stock FROM daily_menu WHERE id=?", [lunch.menuId])
    )[0].stock,
    1,
  );
  assert.equal(
    (
      await rows<any>(
        "SELECT COUNT(*) count FROM payment_exceptions WHERE order_id=?",
        [orderId],
      )
    )[0].count,
    1,
  );
  await assert.rejects(() =>
    transition(winner, orderId, "CANCELLED", "Duplicate"),
  );
  await saveMenu(chef, {
    date,
    productId,
    mealId: "lunch",
    stock: 5,
    salePrice: null,
    enabled: true,
  });
  const second = await createOrder(user, {
    ...base,
    idempotencyKey: randomUUID(),
  });
  orderIds.push(second.id);
  await exec("UPDATE orders SET expires_at=? WHERE id=?", [
    sqlDate(new Date(Date.now() - 1000)),
    second.id,
  ]);
  await expireOrders();
  assert.equal((await getOrder(second.id, user)).status, "EXPIRED");
  const webhookKey = generateWebhookKey();
  await exec("INSERT INTO sepay_integrations VALUES (?,?,TRUE,NULL,?,?)", [
    chefId,
    webhookKeyHash(webhookKey),
    sqlDate(),
    sqlDate(),
  ]);
  const third = await createOrder(user, {
    ...base,
    idempotencyKey: randomUUID(),
  });
  orderIds.push(third.id);
  const retry = await createOrder(user, {
    ...base,
    idempotencyKey: (
      await rows<any>("SELECT idempotency_key FROM orders WHERE id=?", [
        third.id,
      ])
    )[0].idempotency_key,
  });
  assert.equal(retry.id, third.id, "retry never consumes a second slot");
  const thirdOrder = await getOrder(third.id, user);
  const webhook = new Request("http://localhost/api/sepay/webhook/" + chefId, {
    method: "POST",
    headers: {
      authorization: "Apikey " + webhookKey,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      id: String(Date.now()),
      gateway: "Vietcombank",
      transactionDate: sqlDate(new Date(Date.now() + 7 * 3600000)).slice(0, 19),
      accountNumber: "0000000000000",
      content: thirdOrder.transfer_content,
      transferType: "in",
      transferAmount: thirdOrder.total,
      referenceCode: randomUUID(),
    }),
  });
  await receiveSePay(chefId, webhook);
  assert.equal(
    (await getOrder(third.id, user)).status,
    "ACCEPTED",
    "SePay confirms and accepts a preorder before the service day",
  );
  assert.equal((await getOrder(third.id, chef)).payment_status, "PAID_AUTO");
  await assert.rejects(
    () => transition(chef, third.id, "PREPARING"),
    /Chưa đến giờ chuẩn bị/,
  );
  assert.ok(
    (await listOrders(chef, true, false, "upcoming")).some(
      (o) => o.id === third.id,
    ),
  );
  await exec("UPDATE order_delivery SET cancel_before=? WHERE order_id=?", [
    sqlDate(new Date(Date.now() - 1000)),
    third.id,
  ]);
  await assert.rejects(
    () => transition(user, third.id, "CANCELLED", "After cutoff"),
    /quá hạn/,
  );

  assert.equal(
    (await listOrders(chef, true, true)).filter((o) => o.id === third.id)
      .length,
    0,
    "tomorrow is not today's processing queue",
  );
  // Pausing today's kitchen must not pause tomorrow's schedules.
  await setKitchen(chef, false);
  assert.equal(
    (await chefSchedules(chef, date)).schedules.every(
      (s: any) => s.state === "published",
    ),
    true,
  );
  await exec(
    "UPDATE orders SET status='COMPLETED',payment_status='PAID_MANUAL' WHERE id=?",
    [third.id],
  );
  const reorder = await getReorderOptions(user, third.id, location);
  assert.equal(
    reorder.options[0].eligible,
    true,
    "reorder offers automatic slots while food stock remains",
  );
  assert.match(reorder.options[0].href!, /day=tomorrow/);
  const overview = await adminPreorderOverview();
  assert.ok(overview.days.some((d: any) => d.chef_id === chefId));
  const secondProductMenu = pages.find((d) => d.id === product2)!.menuId;
  const parallel = await Promise.all([
    createOrder(user, {
      ...base,
      items: [{ menuId: secondProductMenu, quantity: 1 }],
      idempotencyKey: randomUUID(),
    }),
    createOrder(user2, {
      ...base,
      items: [{ menuId: secondProductMenu, quantity: 1 }],
      idempotencyKey: randomUUID(),
    }),
  ]);
  assert.equal(
    parallel.length,
    2,
    "automatic windows do not impose a chef-configured per-window order limit",
  );
  await transition(user, parallel[0].id, "CANCELLED", "Fixture cleanup");
  await transition(user2, parallel[1].id, "CANCELLED", "Fixture cleanup");
  // Existing paid/delivered order windows survive converting older manual slots.
  const legacySlot = randomUUID();
  const legacyStart = new Date(Date.parse(lunch.opensAt!) + 15 * 60000),
    legacyEnd = new Date(legacyStart.getTime() + 30 * 60000);
  await exec("INSERT INTO delivery_slots VALUES (?,?,?,?,?,TRUE)", [
    legacySlot,
    lunch.scheduleId,
    sqlDate(legacyStart),
    sqlDate(legacyEnd),
    3,
  ]);
  await exec(
    "UPDATE order_delivery SET slot_id=?,starts_at=?,ends_at=? WHERE order_id=?",
    [legacySlot, sqlDate(legacyStart), sqlDate(legacyEnd), third.id],
  );
  await ensureAutomaticDeliverySlots();
  assert.equal(
    (await getOrder(third.id, user)).delivery_starts_at,
    sqlDate(legacyStart),
  );
  assert.equal(
    (await getOrder(third.id, user)).delivery_ends_at,
    sqlDate(legacyEnd),
  );
  assert.equal(
    (
      await rows<{ enabled: number }>(
        "SELECT enabled FROM delivery_slots WHERE id=?",
        [legacySlot],
      )
    )[0].enabled,
    0,
  );
  // Advancing the catalog clock must reclassify the same rows, not copy/reset them.
  const combined = await feed(location, { chefId });
  assert.equal(combined.dishes.filter((d) => d.id === productId).length, 1);
  const [session] = await rows<any>(
    "SELECT id FROM kitchen_sessions WHERE chef_id=? AND service_date=?",
    [chefId, date],
  );
  const scheduleIds = (
    await rows<{ id: string }>(
      "SELECT id FROM preorder_meals WHERE session_id=?",
      [session.id],
    )
  ).map((s) => s.id);
  await exec("UPDATE daily_menu SET stock=0 WHERE session_id=?", [session.id]);
  assert.equal(
    (await feed(location, { chefId })).dishes.length,
    0,
    "sold out preorders are hidden before rollover",
  );
  const midnight = new Date(`${date}T00:00:01+07:00`);
  assert.equal(
    (await feed(location, { chefId }, midnight)).dishes.length,
    0,
    "rollover never resets sold-out stock",
  );
  await saveMenu(chef, {
    date,
    productId,
    mealId: "lunch",
    stock: 5,
    salePrice: null,
    enabled: true,
  });
  let rolled = await feed(location, { chefId }, midnight);
  assert.equal(
    rolled.dishes.length,
    1,
    "published meal can still be preordered after midnight",
  );
  assert.equal(rolled.dishes[0].mode, "PREORDER");
  assert.equal(rolled.chefs.length, 1);
  assert.ok(rolled.meals.find((m) => m.id === "lunch")?.preorder);
  const opening = lunch.opensAt!;
  assert.equal(
    (
      await feed(
        location,
        { chefId, limit: 1 },
        new Date(Date.parse(opening) - 1),
      )
    ).dishes[0].mode,
    "PREORDER",
  );
  await exec("UPDATE preorder_meals SET preorder_enabled=FALSE WHERE id=?", [
    lunch.scheduleId,
  ]);
  assert.equal(
    (await feed(location, { chefId }, midnight)).dishes.length,
    0,
    "disabled preorder is hidden until opening",
  );
  rolled = await feed(location, { chefId }, new Date(opening));
  assert.equal(rolled.dishes.length, 1);
  assert.equal(rolled.dishes[0].mode, "REGULAR");
  await exec("UPDATE preorder_meals SET preorder_enabled=TRUE WHERE id=?", [
    lunch.scheduleId,
  ]);
  assert.equal(
    rolled.dishes[0].menuId,
    lunch.menuId,
    "rollover keeps the original menu identity",
  );
  assert.equal(
    rolled.dishes[0].stock,
    5,
    "only explicitly added remaining stock is offered",
  );
  assert.equal(
    (await feed(location, { chefId, day: "tomorrow" }, midnight)).dishes.length,
    0,
    "new tomorrow is empty",
  );
  assert.equal(
    (
      await feed(
        location,
        { chefId },
        new Date(Date.parse(lunch.cutoffAt) + 1000),
      )
    ).dishes.length,
    0,
    "automatic slots never extend the meal cutoff",
  );
  const legacyToday = await rows<{ id: string }>(
    "SELECT id FROM kitchen_sessions WHERE chef_id=? AND service_date=?",
    [chefId, serviceDate()],
  );
  await exec("UPDATE kitchen_sessions SET is_open=TRUE WHERE id=?", [
    legacyToday[0].id,
  ]);
  const legacyId = randomUUID();
  await exec("INSERT INTO daily_menu VALUES (?,?,?,?,?,?,?,?,?)", [
    legacyId,
    legacyToday[0].id,
    productId,
    "late",
    sqlDate(new Date(Date.now() + 3 * 3600000)),
    4,
    null,
    null,
    true,
  ]);
  const mixed = await feed(location, { chefId });
  const mixedDish = mixed.dishes.find((d) => d.id === productId)!;
  assert.equal(mixed.dishes.filter((d) => d.id === productId).length, 1);
  assert.equal(
    new Set(mixedDish.options!.map((o) => o.serviceDate)).size,
    2,
    "one card groups today and tomorrow",
  );
  assert.ok(mixedDish.options!.some((o) => o.mode === "REGULAR"));
  assert.ok(mixedDish.options!.some((o) => o.mode === "PREORDER"));
  await exec("UPDATE daily_menu SET stock=0 WHERE id=?", [legacyId]);
  const futureOnly = (await feed(location, { chefId })).dishes.find(
    (d) => d.id === productId,
  )!;
  assert.equal(
    futureOnly.mode,
    "PREORDER",
    "selling out today retains tomorrow's choice",
  );
  // Today's published meal is a normal order, even without any enabled delivery slots.
  const todayScheduleId = randomUUID();
  await exec(
    "INSERT INTO preorder_meals (id,session_id,meal_id,state,preorder_enabled,opens_at,cutoff_at,cancel_before) VALUES (?,?,'late','published',TRUE,?,?,?)",
    [
      todayScheduleId,
      legacyToday[0].id,
      sqlDate(new Date(Date.now() - 3600000)),
      sqlDate(new Date(Date.now() + 3 * 3600000)),
      sqlDate(),
    ],
  );
  const menuWithPreorder = {
    date: serviceDate(),
    productId: product2,
    allowPreorderTomorrow: true,
    meals: [{ mealId: "late", stock: 4, salePrice: null, enabled: true }],
  };
  await saveMenus(chef, menuWithPreorder);
  const copied = (await feed(location, { chefId, day: "tomorrow" })).dishes
    .find((d) => d.id === product2)!
    .options!.find((o) => o.meal === "late")!;
  assert.equal(
    copied.mode,
    "PREORDER",
    "checkbox publishes tomorrow immediately",
  );
  assert.equal(copied.stock, 4);
  const reservedCopy = await createOrder(user, {
    ...base,
    idempotencyKey: randomUUID(),
    items: [{ menuId: copied.menuId, quantity: 1 }],
    deliverySlotId: copied.slots[0].id,
  });
  const snapshotBefore = await rows(
    "SELECT * FROM order_delivery WHERE order_id=?",
    [reservedCopy.id],
  );
  assert.equal(snapshotBefore.length, 1);
  await saveMenus(chef, {
    ...menuWithPreorder,
    meals: [{ mealId: "late", stock: 8, salePrice: null, enabled: true }],
  });
  assert.equal(
    (
      await rows<{ stock: number }>("SELECT stock FROM daily_menu WHERE id=?", [
        copied.menuId,
      ])
    )[0].stock,
    3,
    "re-saving never replenishes tomorrow's reserved stock",
  );
  assert.deepEqual(
    await rows("SELECT * FROM order_delivery WHERE order_id=?", [
      reservedCopy.id,
    ]),
    snapshotBefore,
  );
  const [todayMenu] = await rows<{ id: string }>(
    "SELECT id FROM daily_menu WHERE session_id=? AND product_id=? AND meal_id='late'",
    [legacyToday[0].id, product2],
  );
  await ensureAutomaticDeliverySlots();
  await exec("UPDATE delivery_slots SET enabled=FALSE WHERE schedule_id=?", [
    todayScheduleId,
  ]);
  const nowCatalog = await feed(location, { chefId, day: "today" });
  assert.ok(
    nowCatalog.dishes.find((d) => d.id === product2),
    "today is visible regardless of slot availability",
  );
  await exec("UPDATE preorder_meals SET opens_at=? WHERE id=?", [
    sqlDate(new Date(Date.now() + 3600000)),
    todayScheduleId,
  ]);
  assert.equal(
    (await feed(location, { chefId, day: "today" })).dishes.length,
    0,
    "a future meal without an available slot stays hidden",
  );
  const beforeOpening = await feed(location, { chefId });
  const tomorrowChoice = beforeOpening.dishes.find((d) => d.id === product2)!;
  assert.ok(
    tomorrowChoice,
    "tomorrow's preorder remains visible when today's meal is not open",
  );
  assert.ok(tomorrowChoice.options!.every((o) => o.mode === "PREORDER"));
  assert.ok(
    beforeOpening.dishes.every((d) =>
      d.options!.every((o) => o.mode !== "WAITING"),
    ),
  );
  await saveChefSchedule(chef, {
    date: serviceDate(),
    mealId: "late",
    state: "published",
    preorderEnabled: true,
  });
  const sameDay = (await feed(location, { chefId, day: "today" })).dishes.find(
    (d) => d.id === product2,
  )!;
  assert.equal(sameDay.mode, "PREORDER");
  assert.equal(sameDay.serviceDate, serviceDate());
  assert.equal(sameDay.menuId, todayMenu.id);
  assert.ok(
    (await feed(location, { chefId })).dishes
      .find((d) => d.id === product2)!
      .options!.some((o) => o.serviceDate === date),
  );
  const todayInput = {
    ...base,
    serviceDate: serviceDate(),
    items: [{ menuId: todayMenu.id, quantity: 1 }],
    deliverySlotId: sameDay.slots!.find((s) => s.enabled)!.id,
    idempotencyKey: randomUUID(),
  };
  assert.equal(
    (await quoteOrder(user, todayInput)).delivery?.wasPreorder,
    true,
  );
  await assert.rejects(
    () => quoteOrder(user, { ...todayInput, deliverySlotId: undefined }),
    /khung giờ/,
  );
  await assert.rejects(
    () =>
      quoteOrder(user, { ...todayInput, deliverySlotId: copied.slots[0].id }),
    /Khung giao/,
  );
  await assert.rejects(
    () => createOrder(user, { ...todayInput, expectedPreorder: false }),
    /chưa mở bán/,
  );
  await setKitchen(chef, false);
  await assert.rejects(() => createOrder(user, todayInput), /tạm ngừng/);
  await setKitchen(chef, true);
  const sameDayOrder = await createOrder(user, todayInput);
  const saved = await getOrder(sameDayOrder.id, user);
  assert.equal(saved.service_date, serviceDate());
  assert.equal(saved.was_preorder, 1);
  assert.equal(
    saved.delivery_starts_at,
    sqlDate(new Date(sameDay.slots!.find((s) => s.enabled)!.startsAt)),
  );
  assert.equal(
    (await feed(location, { chefId, day: "today" })).dishes.find(
      (d) => d.id === product2,
    )!.stock,
    7,
  );
  await exec("UPDATE preorder_meals SET opens_at=? WHERE id=?", [
    sqlDate(new Date(Date.now() - 3600000)),
    todayScheduleId,
  ]);
  await assert.rejects(() => quoteOrder(user, todayInput), /đã mở bán/);
  await assert.rejects(
    () => createOrder(user, { ...todayInput, idempotencyKey: randomUUID() }),
    /đã mở bán/,
  );
  assert.equal(
    (await getOrder(sameDayOrder.id, user)).delivery_starts_at,
    saved.delivery_starts_at,
  );
  assert.equal(
    (await feed(location, { chefId, day: "today" })).dishes.find(
      (d) => d.id === product2,
    )!.stock,
    7,
  );
  await transition(
    user,
    sameDayOrder.id,
    "CANCELLED",
    "Trả suất sau khi bữa mở",
  );
  const normalInput = {
    ...base,
    items: [{ menuId: todayMenu.id, quantity: 1 }],
    serviceDate: serviceDate(),
    expectedPreorder: false,
    deliverySlotId: undefined,
    idempotencyKey: randomUUID(),
  };
  const normalQuote = await quoteOrder(user, normalInput);
  assert.equal(
    normalQuote.delivery,
    null,
    "regular checkout never requires a slot",
  );
  const normalOrder = await createOrder(user, normalInput);
  assert.equal(
    (
      await rows("SELECT * FROM order_delivery WHERE order_id=?", [
        normalOrder.id,
      ])
    ).length,
    0,
  );
  assert.equal(
    (
      await rows<{ stock: number }>("SELECT stock FROM daily_menu WHERE id=?", [
        todayMenu.id,
      ])
    )[0].stock,
    7,
  );
  assert.equal(
    (
      await rows<{ stock: number }>("SELECT stock FROM daily_menu WHERE id=?", [
        copied.menuId,
      ])
    )[0].stock,
    3,
    "today's order does not consume tomorrow stock",
  );
  await assert.rejects(
    () =>
      quoteOrder(user, {
        ...normalInput,
        items: [{ menuId: todayMenu.id, quantity: 99 }],
      }),
    /chỉ còn 7 suất/,
  );
  await setKitchen(chef, false);
  await assert.rejects(
    () => quoteOrder(user, normalInput),
    /tạm ngừng|chưa mở/,
  );
  await setKitchen(chef, true);
  await assert.rejects(
    () => saveMenus(chef, { ...menuWithPreorder, date }),
    /hôm nay/,
  );
  console.log(
    "PASS: today and tomorrow preorders, merged meals/pagination, slots, concurrency, payment snapshots, cancellation/refund, expiry, retry, chef queues, rollover.",
  );
} finally {
  orderIds = (
    await rows<{ id: string }>("SELECT id FROM orders WHERE chef_id=?", [
      chefId,
    ])
  ).map((o) => o.id);
  if (orderIds.length) {
    const requests = await rows<{ id: string }>(
      "SELECT id FROM payment_exceptions WHERE order_id IN (?)",
      [orderIds],
    );
    if (requests.length)
      await exec(
        "DELETE FROM payment_request_details WHERE exception_id IN (?)",
        [requests.map((r) => r.id)],
      );
    for (const table of [
      "order_delivery",
      "sepay_order_settings",
      "sepay_transactions",
      "order_delivery_reminders",
      "order_events",
      "order_items",
      "payment_exceptions",
      "analytics_order_context",
    ]) {
      try {
        await exec(`DELETE FROM ${table} WHERE order_id IN (?)`, [orderIds]);
      } catch (e) {
        if ((e as any).code !== "ER_NO_SUCH_TABLE") throw e;
      }
    }
    await exec("DELETE FROM orders WHERE id IN (?)", [orderIds]);
  }
  const schedules = await rows<{ id: string }>(
    "SELECT s.id FROM preorder_meals s JOIN kitchen_sessions k ON k.id=s.session_id WHERE k.chef_id=?",
    [chefId],
  );
  if (schedules.length) {
    await exec("DELETE FROM delivery_slots WHERE schedule_id IN (?)", [
      schedules.map((s) => s.id),
    ]);
    await exec("DELETE FROM preorder_meals WHERE id IN (?)", [
      schedules.map((s) => s.id),
    ]);
  }
  await exec(
    "DELETE m FROM daily_menu m JOIN kitchen_sessions k ON k.id=m.session_id WHERE k.chef_id=?",
    [chefId],
  );
  await exec("DELETE FROM kitchen_sessions WHERE chef_id=?", [chefId]);
  await exec("DELETE FROM sepay_transaction_details WHERE chef_id=?", [chefId]);
  await exec("DELETE FROM sepay_integrations WHERE chef_id=?", [chefId]);
  await exec("DELETE FROM products WHERE chef_id=?", [chefId]);
  await exec("DELETE FROM chefs WHERE id=?", [chefId]);
  for (const a of actors) {
    await exec("DELETE FROM push_queue WHERE user_id=?", [a.id]).catch(
      () => {},
    );
    await exec("DELETE FROM notifications WHERE user_id=?", [a.id]);
    await exec("DELETE FROM realtime_outbox WHERE user_id=?", [a.id]);
    await exec("DELETE FROM audit_logs WHERE actor_id=?", [a.id]);
    await exec("DELETE FROM users WHERE id=?", [a.id]);
  }
  if (originalDelivery)
    await exec("UPDATE platform_settings SET value=? WHERE id='delivery'", [
      originalValue,
    ]);
  else await exec("DELETE FROM platform_settings WHERE id='delivery'");
  if (originalGoong) process.env.GOONG_API_KEY = originalGoong;
  await pool().end();
}
