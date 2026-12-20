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
import { saveMenu, setKitchen } from "../src/lib/manage";
import { feed } from "../src/lib/catalog";
import {
  createOrder,
  transition,
  getOrder,
  expireOrders,
  listOrders,
} from "../src/lib/orders";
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
  for (const mealId of ["breakfast", "lunch"]) {
    await saveMenu(chef, {
      date,
      productId,
      mealId,
      stock: 5,
      salePrice: null,
      enabled: true,
    });
    if (mealId === "lunch")
      await saveMenu(chef, {
        date,
        productId: product2,
        mealId,
        stock: 3,
        salePrice: null,
        enabled: true,
      });
    const template = settings.openings.find((m) => m.mealId === mealId)!;
    const [h, m] = template.time.split(":").map(Number);
    const minutes = h * 60 + m + 30;
    await saveChefSchedule(chef, {
      date,
      mealId,
      state: "published",
      preorderEnabled: true,
      slots: [
        {
          start: template.time,
          end:
            String(Math.floor(minutes / 60) % 24).padStart(2, "0") +
            ":" +
            String(minutes % 60).padStart(2, "0"),
          capacity: 1,
          enabled: true,
        },
      ],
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
    "capacity one cannot be oversold concurrently",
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
    5,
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
    "PAID",
    "SePay confirms payment before the service day",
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
    "reorder can offer another meal when the original slot is full",
  );
  assert.match(reorder.options[0].href!, /day=tomorrow/);
  const overview = await adminPreorderOverview();
  assert.ok(overview.days.some((d: any) => d.chef_id === chefId));
  // Simulate the calendar rolling over without changing the OS clock.
  const [session] = await rows<any>(
    "SELECT id FROM kitchen_sessions WHERE chef_id=? AND service_date=?",
    [chefId, date],
  );
  await exec(
    "DELETE FROM kitchen_sessions WHERE chef_id=? AND service_date=?",
    [chefId, serviceDate()],
  );
  await exec("UPDATE kitchen_sessions SET service_date=? WHERE id=?", [
    serviceDate(),
    session.id,
  ]);
  await exec(
    "UPDATE preorder_meals SET opens_at=?,cutoff_at=? WHERE session_id=?",
    [
      sqlDate(new Date(Date.now() - 1000)),
      sqlDate(new Date(Date.now() + 7200000)),
      session.id,
    ],
  );
  await exec("UPDATE daily_menu SET cutoff_at=? WHERE session_id=?", [
    sqlDate(new Date(Date.now() + 7200000)),
    session.id,
  ]);
  await exec(
    "UPDATE delivery_slots SET starts_at=?,ends_at=? WHERE schedule_id=?",
    [
      sqlDate(new Date(Date.now() + 600000)),
      sqlDate(new Date(Date.now() + 1800000)),
      lunch.scheduleId,
    ],
  );
  catalog = await feed(location, { chefId, day: "today" });
  assert.equal(catalog.dishes.find((d) => d.id === productId)!.mode, "REGULAR");
  await assert.rejects(
    () =>
      createOrder(user, {
        ...base,
        serviceDate: serviceDate(),
        idempotencyKey: randomUUID(),
      }),
    /chuyển sang hôm nay/,
  );
  console.log(
    "PASS: tomorrow only, merged meals/pagination, slots, concurrency, payment snapshots, cancellation/refund, expiry, retry, chef queues, rollover.",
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
