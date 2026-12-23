import {
  deleteChefProduct,
  cartAvailability,
} from "../src/lib/product-deletions";
import {
  processRefundReminders,
  requestRefundHelp,
} from "../src/lib/refund-reminders";
import { refundHold } from "../src/lib/refund-store";
import {
  submitPaymentResolution,
  reviewPaymentException,
  listAdminPaymentExceptions,
  listPaymentRequests,
  submitPaymentRequest,
} from "../src/lib/payment-requests";
import { feed, nearbyMapChefs } from "../src/lib/catalog";
import { ensureProductDeletionSchema } from "../src/lib/product-deletion-schema";
import { chefOverview, saveProduct } from "../src/lib/manage";
import { adminOrderDetail } from "../src/lib/admin-orders";
import { adminProductAnalytics } from "../src/lib/admin-products";
import {
  publicToppings,
  setMenuTopping,
  withToppings,
} from "../src/lib/topping-store";
import { expireOrders } from "../src/lib/orders";
import { getReorderOptions } from "../src/lib/reorder";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import mysql from "mysql2/promise";
import { exec, rows, pool, sqlDate } from "../src/lib/db";
import { type Actor, serviceDate } from "../src/lib/domain";
import {
  saveKitchenSettings,
  ensureDeliveryPricingSchema,
} from "../src/lib/delivery-pricing-store";
import { quoteOrder } from "../src/lib/quote";
import { createOrder, getOrder, transition } from "../src/lib/orders";
import { receiveSePay } from "../src/lib/sepay-webhook";
import { generateWebhookKey, webhookKeyHash } from "../src/lib/sepay-config";
import { nextServiceDate } from "../src/lib/preorder-domain";
import { chefSchedules, saveChefSchedule } from "../src/lib/preorders";
import { saveMenus } from "../src/lib/manage";

const original = new URL(process.env.DATABASE_URL!);
assert.equal(original.hostname, "127.0.0.1");
assert.equal(original.port, process.env.TEST_MYSQL_PORT || "3307");
const name = "tgbd_toppings_" + randomUUID().replaceAll("-", "");
const setup = await mysql.createConnection({
  host: original.hostname,
  port: Number(original.port),
  user: decodeURIComponent(original.username),
  password: decodeURIComponent(original.password),
  multipleStatements: true,
});
const target = new URL(original);
target.pathname = "/" + name;
process.env.DATABASE_URL = target.href;
const originalFetch = globalThis.fetch,
  originalKey = process.env.GOONG_API_KEY;
process.env.GOONG_API_KEY = "local-fixture-only";
const metres = 2400;
globalThis.fetch = async (input, init) => {
  const url = new URL(
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url,
  );
  assert.equal(url.hostname, "rsapi.goong.io", "No external requests");
  assert.equal(url.searchParams.get("vehicle"), "bike");
  return Response.json({
    routes: [
      {
        legs: [{ distance: { value: metres }, duration: { value: 0 } }],
        overview_polyline: { points: "" },
      },
    ],
  });
};
const [owner, buyer, otherOwner] = ["chef", "user", "chef"].map(
  (role, i): Actor => ({
    id: randomUUID(),
    name: "Pricing QA " + i,
    email: randomUUID() + "@pricing.invalid",
    role: role as Actor["role"],
    phone: "0901234567",
    active: 1,
  }),
);
const chefId = randomUUID(),
  otherChef = randomUUID(),
  product = randomUUID(),
  menu = randomUUID(),
  session = randomUUID(),
  voucher = randomUUID();
const bands = [
  { upToMeters: 2000, pricePerKm: 5000 },
  { upToMeters: 5000, pricePerKm: 6000 },
];
const settings = {
  address: "Địa chỉ bếp kiểm thử",
  area: "Phường kiểm thử",
  lat: 10,
  lng: 106,
  radiusKm: 5,
  bio: "",
};
const input = {
  items: [{ menuId: menu, quantity: 1 }],
  lat: 10.001,
  lng: 106,
  address: "Địa chỉ khách kiểm thử",
  phone: buyer.phone,
  recipient: "Khách kiểm thử",
};
const vcode = "V" + randomUUID().replaceAll("-", "").slice(0, 12);
let txid = 100000000;
const hookKey = generateWebhookKey();
async function save(value: any) {
  return saveKitchenSettings(owner, { ...settings, deliveryPricing: value });
}
async function quote(extra: any = {}) {
  return quoteOrder(buyer, { ...input, ...extra });
}
async function payment(id: string, amount: number, eventId = String(++txid)) {
  const o = await getOrder(id, buyer);
  return receiveSePay(
    chefId,
    new Request("http://localhost/api/webhooks/sepay/" + chefId, {
      method: "POST",
      headers: { authorization: "Apikey " + hookKey },
      body: JSON.stringify({
        id: eventId,
        gateway: "Vietcombank",
        accountNumber: "0000000000000",
        transactionDate: sqlDate(new Date(Date.now() + 7 * 3600000)).slice(
          0,
          19,
        ),
        content: o.transfer_content,
        transferType: "in",
        transferAmount: amount,
        referenceCode: "r" + eventId,
      }),
    }),
  );
}
let createdDB = false;
try {
  await setup.query(
    `CREATE DATABASE \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
  );
  createdDB = true;
  await setup.query(`USE \`${name}\``);
  for (const f of (await readdir(new URL("../database/", import.meta.url)))
    .filter((f) => f.endsWith(".sql"))
    .sort())
    await setup.query(
      await readFile(new URL("../database/" + f, import.meta.url), "utf8"),
    );
  const migration = await readFile(
    new URL("../database/019_chef_delivery_pricing.sql", import.meta.url),
    "utf8",
  );
  await setup.query(migration);
  await setup.query(
    await readFile(
      new URL("../database/021_product_toppings.sql", import.meta.url),
      "utf8",
    ),
  );
  await ensureDeliveryPricingSchema();
  for (const a of [owner, buyer, otherOwner])
    await exec(
      "INSERT INTO users (id,name,email,phone,password_hash,role,created_at) VALUES (?,?,?,?,?,?,?)",
      [a.id, a.name, a.email, a.phone, "fixture", a.role, sqlDate()],
    );
  for (const [id, user] of [
    [chefId, owner],
    [otherChef, otherOwner],
  ] as const)
    await exec(
      "INSERT INTO chefs (id,user_id,name,bio,address,area,lat,lng,status,radius_km,bank_bin,bank_name,account_no,account_name,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      [
        id,
        user.id,
        "Bếp QA",
        "",
        settings.address,
        settings.area,
        10,
        106,
        "approved",
        5,
        "970436",
        "Vietcombank",
        "0000000000000",
        "QA ONLY",
        sqlDate(),
      ],
    );
  await exec(
    "INSERT INTO products (id,chef_id,name,description,price,image_url,created_at) VALUES (?,?,?,?,?,?,?)",
    [product, chefId, "Món QA", "Món QA", 69000, "/icon.svg", sqlDate()],
  );
  await exec("INSERT INTO kitchen_sessions VALUES (?,?,?,?,?)", [
    session,
    chefId,
    serviceDate(),
    true,
    sqlDate(),
  ]);
  await exec(
    "INSERT INTO daily_menu (id,session_id,product_id,meal_id,cutoff_at,stock) VALUES (?,?,?,?,?,?)",
    [
      menu,
      session,
      product,
      "lunch",
      sqlDate(new Date(Date.now() + 24 * 3600000)),
      30,
    ],
  );
  await exec("INSERT INTO vouchers VALUES (?,?,?,?,?,?,?,?,?,TRUE)", [
    voucher,
    vcode,
    "Voucher QA",
    chefId,
    10000,
    0,
    20,
    0,
    sqlDate(new Date(Date.now() + 86400000)),
  ]);
  const migration20 = await readFile(
    new URL("../database/020_product_deletions.sql", import.meta.url),
    "utf8",
  );
  await setup.query(migration20);
  await setup.query(migration20);
  await ensureProductDeletionSchema();
  await save({ enabled: true, version: 0, bands });
  await exec("UPDATE vouchers SET min_subtotal=50000 WHERE id=?", [voucher]);
  const p2 = randomUUID(),
    m2 = randomUUID();
  const image = "https://images.unsplash.com/photo-1511690743698-d9d85f2fbf38";
  await exec("UPDATE products SET image_url=? WHERE id=?", [image, product]);
  await exec(
    "INSERT INTO products (id,chef_id,name,description,price,image_url,created_at) VALUES (?,?,?,?,?,?,?)",
    [p2, chefId, "Salad QA", "Salad QA", 15000, image, sqlDate()],
  );
  await exec(
    "INSERT INTO daily_menu (id,session_id,product_id,meal_id,cutoff_at,stock) VALUES (?,?,?,?,?,?)",
    [
      m2,
      session,
      p2,
      "lunch",
      sqlDate(new Date(Date.now() + 24 * 3600000)),
      30,
    ],
  );
  await exec("INSERT INTO favorites VALUES (?,?,?)", [
    buyer.id,
    product,
    sqlDate(),
  ]);
  const tomorrow = nextServiceDate();
  await saveMenus(owner, {
    date: tomorrow,
    productId: product,
    meals: [{ mealId: "lunch", stock: 5, salePrice: null, enabled: true }],
  });
  await saveChefSchedule(owner, {
    date: tomorrow,
    mealId: "lunch",
    state: "published",
    preorderEnabled: true,
  });
  const sch = (await chefSchedules(owner, tomorrow)).schedules.find(
    (s: any) => s.meal_id === "lunch",
  )!;
  const [preMenu] = await rows<any>(
    "SELECT m.id FROM daily_menu m JOIN kitchen_sessions k ON k.id=m.session_id WHERE k.chef_id=? AND k.service_date=?",
    [chefId, tomorrow],
  );
  const preInput = {
    items: [{ menuId: preMenu.id, quantity: 1 }],
    serviceDate: tomorrow,
    expectedPreorder: true,
    deliverySlotId: sch.slots[0].id,
  };
  await exec("INSERT INTO sepay_integrations VALUES (?,?,TRUE,NULL,?,?)", [
    chefId,
    webhookKeyHash(hookKey),
    sqlDate(),
    sqlDate(),
  ]);

  const data = {
    name: "Lẩu QA",
    price: 69000,
    description: "Lẩu 1 người",
    imageUrl: image,
  };
  const choices = [
    { name: "Bò thêm", price: 15000 },
    { name: "Trứng", price: 5000 },
    { name: "Rau", price: 0 },
  ];
  const read = async () =>
    (await chefOverview(owner)).products.find(
      (p: any) => p.id === product,
    ) as any;
  const stock = async () =>
    Number(
      (await rows<any>("SELECT stock FROM daily_menu WHERE id=?", [menu]))[0]
        .stock,
    );
  await saveProduct(owner, { ...data, toppings: choices }, product);
  const p = await read();
  const [beef, egg, free] = p.toppings;
  assert.equal(p.toppings.length, 3);
  await assert.rejects(
    saveProduct(otherOwner, { ...data, toppings: choices }, product),
  );
  await assert.rejects(saveProduct(owner, { ...data, toppings: [] }, product), {
    status: 409,
  });
  const toggle = (available: boolean) =>
    setMenuTopping(owner, menu, { toppingId: beef.id, available });
  await assert.rejects(
    setMenuTopping(otherOwner, menu, { toppingId: beef.id, available: false }),
  );
  await toggle(false);
  assert.equal((await publicToppings(menu)).toppings[0].available, false);
  assert.equal((await publicToppings(preMenu.id)).toppings[0].available, true);
  const custom = {
    menuId: menu,
    lineId: "extra",
    quantity: 1,
    toppingIds: [egg.id, beef.id, free.id],
  };
  const mixed = {
    items: [{ menuId: menu, lineId: "plain", quantity: 1 }, custom],
    voucher: vcode,
  };
  await assert.rejects(quote(mixed), { code: "TOPPING_UNAVAILABLE" });
  await toggle(true);
  await assert.rejects(quote({ items: [{ ...custom, menuId: m2 }] }));
  const event = randomUUID();
  await exec("INSERT INTO campaigns VALUES (?,?,TRUE,?,?,?)", [
    event,
    "QA",
    sqlDate(new Date(Date.now() - 60000)),
    sqlDate(new Date(Date.now() + 3600000)),
    sqlDate(),
  ]);
  await exec(
    "UPDATE daily_menu SET campaign_id=?,sale_price=59000 WHERE id=?",
    [event, menu],
  );
  const sale = await quote(mixed);
  assert.deepEqual(
    [sale.items[1].basePrice, sale.items[1].price, sale.total],
    [59000, 79000, 140000],
  );
  await exec(
    "UPDATE daily_menu SET campaign_id=NULL,sale_price=NULL WHERE id=?",
    [menu],
  );
  await exec("UPDATE vouchers SET min_subtotal=150000 WHERE id=?", [voucher]);
  const q = await quote(mixed);
  assert.deepEqual(
    [q.subtotal, q.discount, q.deliveryFee, q.total],
    [158000, 10000, 12000, 160000],
  );
  const order = {
    ...input,
    ...mixed,
    items: mixed.items.map((i, n) => ({
      ...i,
      expectedSelection: q.items[n].selection,
    })),
    expectedTotal: q.total,
    expectedDeliveryFee: q.deliveryFee,
    idempotencyKey: randomUUID(),
  };
  await exec("UPDATE daily_menu SET stock=1 WHERE id=?", [menu]);
  await assert.rejects(quote(mixed));
  await assert.rejects(createOrder(buyer, order));
  await exec("UPDATE daily_menu SET stock=30 WHERE id=?", [menu]);
  await toggle(false);
  await assert.rejects(createOrder(buyer, order), {
    code: "TOPPING_UNAVAILABLE",
  });
  assert.deepEqual(
    (
      (await cartAvailability({
        menuIds: [menu],
        selections: [{ menuId: menu, ids: custom.toppingIds }],
      })) as any
    ).unavailableToppings[0].ids,
    [beef.id],
  );
  await toggle(true);
  const edit = async (toppings: any[]) =>
    saveProduct(
      owner,
      { ...data, toppings, toppingVersion: (await read()).toppingVersion },
      product,
    );
  await edit([{ ...beef, name: "Thịt bò" }, egg, free]);
  await assert.rejects(createOrder(buyer, order), { code: "QUOTE_CHANGED" });
  await edit([{ ...beef, price: 16000 }, egg, free]);
  await assert.rejects(createOrder(buyer, order), { code: "QUOTE_CHANGED" });
  await edit([{ ...beef, active: false }, egg, free]);
  await assert.rejects(createOrder(buyer, order), {
    code: "TOPPING_UNAVAILABLE",
  });
  assert.equal(await stock(), 30);
  await edit(p.toppings);
  const first = await createOrder(buyer, order);
  assert.equal((await createOrder(buyer, order)).id, first.id);
  assert.equal(await stock(), 28);
  const single = { items: [custom] };
  const qs = await quote(single);
  const make = () =>
    createOrder(buyer, {
      ...input,
      items: [{ ...custom, expectedSelection: qs.items[0].selection }],
      expectedTotal: qs.total,
      expectedDeliveryFee: qs.deliveryFee,
      idempotencyKey: randomUUID(),
    });
  const partial = await make(),
    cancel = await make();
  await exec("UPDATE daily_menu SET stock=1 WHERE id=?", [menu]);
  const race = await Promise.allSettled([make(), make()]);
  assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(await stock(), 0);
  await payment(partial.id, 10000);
  await exec("UPDATE orders SET expires_at=? WHERE id=?", [
    sqlDate(new Date(Date.now() - 2000)),
    partial.id,
  ]);
  await expireOrders();
  await expireOrders();
  assert.equal(
    (await getOrder(partial.id, buyer)).payment_status,
    "REFUND_PENDING",
  );
  assert.equal(await stock(), 1);
  await payment(cancel.id, qs.total);
  await exec("UPDATE orders SET payment_confirmed_at=? WHERE id=?", [
    sqlDate(new Date(Date.now() - 11 * 60000)),
    cancel.id,
  ]);
  await transition(buyer, cancel.id, "CANCELLED", "Bếp không thể giao");
  assert.equal(
    (
      await rows<any>(
        "SELECT amount FROM payment_exceptions WHERE order_id=?",
        [cancel.id],
      )
    )[0].amount,
    qs.total,
  );
  assert.equal(await stock(), 2);
  // Exercise the same paid, cancelled order through its refund lifecycle.
  const admin: Actor = {
    ...otherOwner,
    id: randomUUID(),
    role: "admin",
    email: randomUUID() + "@qa.invalid",
  };
  await exec(
    "INSERT INTO users (id,name,email,phone,password_hash,role,created_at) VALUES (?,?,?,?,?,?,?)",
    [
      admin.id,
      admin.name,
      admin.email,
      admin.phone,
      "fixture",
      admin.role,
      sqlDate(),
    ],
  );
  const evidenceAssetId = randomUUID();
  await exec("INSERT INTO assets VALUES (?,?,?,?,?,?,?,?)", [
    evidenceAssetId,
    owner.id,
    "document",
    "/qa",
    "qa",
    "image/webp",
    "proof.webp",
    sqlDate(),
  ]);
  // Recreate an existing paid cancellation from before migration 022.
  const followupMigration = await readFile(
    new URL("../database/022_refund_followups.sql", import.meta.url),
    "utf8",
  );
  const [originalRequest] = await listPaymentRequests(cancel.id);
  assert.equal(originalRequest.mandatory, 1);
  await exec("DELETE FROM refund_followups WHERE exception_id=?", [
    originalRequest.id,
  ]);
  await exec(
    "INSERT INTO platform_settings VALUES ('analytics_sla',?) ON DUPLICATE KEY UPDATE value=VALUES(value)",
    [JSON.stringify({ acceptMinutes: 10, profileHours: 48, refundHours: 2 })],
  );
  await setup.query(followupMigration);
  const [restored] = await listPaymentRequests(cancel.id);
  assert.equal(restored.mandatory, 1);
  const [timing] = await rows<{ minutes: number }>(
    "SELECT TIMESTAMPDIFF(MINUTE,e.created_at,f.due_at) minutes FROM refund_followups f JOIN payment_exceptions e ON e.id=f.exception_id WHERE e.id=?",
    [restored.id],
  );
  assert.equal(timing.minutes, 120);
  await exec("DELETE FROM platform_settings WHERE id='analytics_sla'");
  await setup.query(followupMigration);
  const [req] = await listPaymentRequests(cancel.id);
  assert.equal(req.due_at, restored.due_at);
  assert.equal(req.mandatory, 1);
  assert.ok(req.due_at);
  const proof = {
    requestId: req.id,
    note: "Đã chuyển lại cho khách",
    resolution: "REFUNDED",
    evidenceAssetId,
  };
  const approve = { action: "APPROVE", note: "Đã kiểm tra biên lai" };
  const reject = { action: "REJECT", note: "Cần bổ sung biên lai" };
  await assert.rejects(requestRefundHelp(otherOwner, cancel.id));
  await Promise.all([
    requestRefundHelp(buyer, cancel.id),
    requestRefundHelp(buyer, cancel.id),
  ]);
  const countEvent = async (event: string) =>
    (
      await rows<{ n: number }>(
        "SELECT COUNT(*) n FROM notification_context WHERE order_id=? AND event_type=?",
        [cancel.id, event],
      )
    )[0].n;
  assert.equal(await countEvent("REFUND_HELP"), 1);
  assert.equal(await refundHold(chefId), false);
  await assert.rejects(
    submitPaymentResolution(owner, cancel.id, {
      ...proof,
      resolution: "RESOLVED",
    }),
    /bằng chứng hoàn tiền/,
  );
  await assert.rejects(reviewPaymentException(admin, String(req.id), approve));
  await exec(
    "UPDATE refund_followups SET remind_at=DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 1 SECOND) WHERE exception_id=?",
    [req.id],
  );
  await Promise.all([processRefundReminders(), processRefundReminders()]);
  assert.equal(await countEvent("REFUND_REMINDER"), 1);
  // A valid submission before deadline must not penalize the chef for admin delay.
  await submitPaymentResolution(owner, cancel.id, proof);
  await exec(
    "UPDATE refund_followups SET due_at=DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 1 SECOND) WHERE exception_id=?",
    [req.id],
  );
  await processRefundReminders();
  assert.equal(await countEvent("REFUND_REVIEW_OVERDUE"), 1);
  assert.equal(await refundHold(chefId), false);
  await reviewPaymentException(admin, String(req.id), reject);
  assert.equal(await refundHold(chefId), false);
  const late = await make();
  await transition(buyer, late.id, "CANCELLED", "Đổi địa chỉ nhận hàng");
  assert.equal((await listPaymentRequests(late.id)).length, 0);
  assert.equal((await payment(late.id, qs.total)).result, "LATE");
  const [second] = await listPaymentRequests(late.id);
  assert.equal(second.mandatory, 1);
  assert.equal(second.amount, qs.total);
  assert.ok((await feed(input, { chefId })).dishes.length);
  await exec(
    "UPDATE refund_followups SET block_at=UTC_TIMESTAMP(3),due_at=UTC_TIMESTAMP(3) WHERE chef_id=? AND mandatory=1",
    [chefId],
  );
  // No scheduled worker needed to enforce an expired deadline.
  assert.equal((await chefOverview(owner)).refundHold, true);
  assert.equal(await refundHold(otherChef), false);
  assert.equal((await feed(input, { chefId })).dishes.length, 0);
  assert.ok(!(await nearbyMapChefs(input)).chefs.some((c) => c.id === chefId));
  await assert.rejects(quote(single), /tạm ngừng/);
  await assert.rejects(quote(preInput), /tạm ngừng/);
  await assert.rejects(make(), /tạm ngừng/);
  assert.equal((await createOrder(buyer, order)).id, first.id);
  assert.equal(await stock(), 2);
  await Promise.all([processRefundReminders(), processRefundReminders()]);
  assert.equal(await countEvent("REFUND_ESCALATED"), 2); // one per stage
  assert.equal(await countEvent("REFUND_OVERDUE"), 2); // chef and admin
  assert.equal((await listAdminPaymentExceptions())[0].held, 1);
  await submitPaymentResolution(owner, cancel.id, proof);
  assert.equal(await refundHold(chefId), true);
  await reviewPaymentException(admin, String(req.id), reject);
  assert.equal(await refundHold(chefId), true);
  await submitPaymentResolution(owner, cancel.id, proof);
  await reviewPaymentException(admin, String(req.id), approve);
  assert.equal(
    (await getOrder(cancel.id, buyer)).payment_status,
    "REFUNDED_MANUAL",
  );
  assert.equal(await refundHold(chefId), true);
  await submitPaymentResolution(owner, late.id, {
    ...proof,
    requestId: second.id,
  });
  await reviewPaymentException(admin, String(second.id), approve);
  assert.equal(await refundHold(chefId), false);
  await assert.rejects(requestRefundHelp(buyer, cancel.id));
  assert.equal(await processRefundReminders(), 0);
  assert.ok((await feed(input, { chefId })).dishes.length);
  console.log(
    "PASS refund enforcement, reminders, escalation, late payment, proof review, multiple holds and reopening.",
  );
  const awaiting = await make();
  const pre = { ...preInput, items: [{ ...custom, menuId: preMenu.id }] };
  const pq = await quote(pre);
  const scheduled = await createOrder(buyer, {
    ...input,
    ...pre,
    items: [{ ...pre.items[0], expectedSelection: pq.items[0].selection }],
    expectedTotal: pq.total,
    expectedDeliveryFee: pq.deliveryFee,
    idempotencyKey: randomUUID(),
  });
  await payment(scheduled.id, pq.total);
  const summary = await chefSchedules(owner, tomorrow);
  assert.ok(JSON.stringify(summary).includes("Bò thêm"));
  await edit([egg, free]);
  await assert.rejects(quote(single));
  assert.equal((await payment(first.id, q.total, "900001")).result, "PAID");
  assert.equal(
    (await payment(first.id, q.total, "900001")).result,
    "DUPLICATE",
  );
  for (const state of ["PREPARING", "DELIVERING", "DELIVERED"])
    await transition(owner, first.id, state);
  await transition(buyer, first.id, "COMPLETED");
  await submitPaymentRequest(buyer, first.id, {
    kind: "REFUND",
    amount: 100000,
    note: "Kiểm tra giao dịch",
    phone: buyer.phone,
  });
  await exec(
    "UPDATE refund_followups SET due_at=DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 1 SECOND) WHERE mandatory=0",
  );
  await processRefundReminders();
  assert.equal(
    await refundHold(chefId),
    false,
    "An unverified claim cannot block a chef",
  );
  const again = await getReorderOptions(buyer, first.id, input);
  assert.equal(again.options.length, 2);
  assert.equal(
    again.options.find((o) => o.toppings?.length)?.toppings?.[0].name,
    "Bò thêm",
  );
  const report = new URLSearchParams({
    from: serviceDate(),
    to: serviceDate(),
    chef: chefId,
  });
  const detail = (await adminOrderDetail(first.id, report)) as any;
  assert.equal(detail.items.length, 2);
  assert.equal(
    detail.items.find((i: any) => i.toppings.length).toppings.length,
    3,
  );
  const productList = (await adminProductAnalytics("list", report)) as any;
  const sold = productList.products.find((p: any) => p.id === product);
  assert.deepEqual([sold.servings, sold.orders, sold.gmv], [2, 1, 148000]);
  assert.equal(
    Number(summary.summary.find((s: any) => s.topping_names)?.quantity),
    1,
  );
  await deleteChefProduct(owner, product);
  assert.equal((await payment(awaiting.id, qs.total)).result, "PAID");
  assert.equal((await getOrder(awaiting.id, buyer)).total, 101000);
  assert.equal((await createOrder(buyer, order)).id, first.id);
  const snapshot = await withToppings(
    await rows<any>(
      "SELECT * FROM order_items WHERE order_id=? ORDER BY unit_price DESC",
      [first.id],
    ),
  );
  assert.equal(snapshot[0].unit_price, 89000);
  assert.deepEqual(
    snapshot[0].toppings.map((t: { name: string }) => t.name),
    ["Bò thêm", "Trứng", "Rau"],
  );
  assert.equal(snapshot[1].toppings.length, 0);
  console.log(
    "PASS toppings integration: ownership, menu scope, validation, repricing, stock race, voucher, payment, refunds, preorder, completion, repeat and snapshots.",
  );
} finally {
  globalThis.fetch = originalFetch;
  if (originalKey === undefined) delete process.env.GOONG_API_KEY;
  else process.env.GOONG_API_KEY = originalKey;
  if (createdDB) {
    await pool().end();
    await setup.query("DROP DATABASE `" + name + "`");
  }
  await setup.end();
}
