import {
  deleteChefProduct,
  cartAvailability,
} from "../src/lib/product-deletions";
import { ensureProductDeletionSchema } from "../src/lib/product-deletion-schema";
import { chefOverview, saveProduct } from "../src/lib/manage";
import { updateChefStock } from "../src/lib/chef-workspace";
import { expireOrders } from "../src/lib/orders";
import { feed, availableFavoriteIds, nearbyMapChefs } from "../src/lib/catalog";
import { getProductReviews } from "../src/lib/product-reviews";
import { getReorderOptions } from "../src/lib/reorder";
import { adminProductAnalytics } from "../src/lib/admin-products";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import mysql from "mysql2/promise";
import { exec, rows, pool, sqlDate } from "../src/lib/db";
import { type Actor, serviceDate } from "../src/lib/domain";
import {
  chefDeliveryPricing,
  saveKitchenSettings,
  savedDeliveryPricing,
  ensureDeliveryPricingSchema,
} from "../src/lib/delivery-pricing-store";
import { quoteOrder } from "../src/lib/quote";
import { createOrder, getOrder, transition } from "../src/lib/orders";
import { receiveSePay } from "../src/lib/sepay-webhook";
import { generateWebhookKey, webhookKeyHash } from "../src/lib/sepay-config";
import { sepayQR } from "../src/lib/sepay-qr";
import { nextServiceDate } from "../src/lib/preorder-domain";
import { chefSchedules, saveChefSchedule } from "../src/lib/preorders";
import { saveMenus, copyTomorrowMenu } from "../src/lib/manage";

const original = new URL(process.env.DATABASE_URL!);
assert.equal(original.hostname, "127.0.0.1");
assert.equal(original.port, process.env.TEST_MYSQL_PORT || "3307");
const name = "tgbd_delete_" + randomUUID().replaceAll("-", "");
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
let metres = 2400,
  failRoute = false,
  calls = 0;
let onRoute: (() => Promise<void>) | undefined;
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
  calls++;
  if (onRoute) {
    const hook = onRoute;
    onRoute = undefined;
    await hook();
  }
  if (failRoute) return new Response("error", { status: 503 });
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
async function create(extra: any = {}) {
  const q = await quote(extra);
  return createOrder(buyer, {
    ...input,
    ...extra,
    expectedTotal: q.total,
    expectedDeliveryFee: q.deliveryFee,
    idempotencyKey: randomUUID(),
  });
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
  const manual = await create();
  await exec("INSERT INTO sepay_integrations VALUES (?,?,TRUE,NULL,?,?)", [
    chefId,
    webhookKeyHash(hookKey),
    sqlDate(),
    sqlDate(),
  ]);
  const attempt = randomUUID();
  const firstQuote = await quote({ voucher: vcode });
  const paid = await createOrder(buyer, {
    ...input,
    voucher: vcode,
    idempotencyKey: attempt,
    expectedTotal: firstQuote.total,
    expectedDeliveryFee: firstQuote.deliveryFee,
  });
  const pre = await create(preInput),
    partial = await create(),
    cancel = await create();
  const before = await getOrder(paid.id, buyer);
  assert.equal(before.total, 71000);
  await assert.rejects(deleteChefProduct(buyer, product), { status: 403 });
  await assert.rejects(deleteChefProduct(otherOwner, product), { status: 404 });
  for (const status of ["pending", "rejected", "needs_changes", "suspended"]) {
    await exec("UPDATE chefs SET status=? WHERE id=?", [status, chefId]);
    await assert.rejects(deleteChefProduct(owner, product), { status: 403 });
  }
  await exec("UPDATE chefs SET status='approved' WHERE id=?", [chefId]);
  await exec("UPDATE users SET active=FALSE WHERE id=?", [owner.id]);
  await assert.rejects(deleteChefProduct(owner, product), { status: 403 });
  await exec("UPDATE users SET active=TRUE WHERE id=?", [owner.id]);
  const previousSession = randomUUID(),
    pastMenu = randomUUID(),
    lateMenu = randomUUID();
  const dayBefore = new Date(Date.now() - 86400000);
  await exec("INSERT INTO kitchen_sessions VALUES (?,?,?,?,?)", [
    previousSession,
    chefId,
    serviceDate(dayBefore),
    true,
    sqlDate(),
  ]);
  await exec(
    "INSERT INTO daily_menu (id,session_id,product_id,meal_id,cutoff_at,stock) VALUES (?,?,?,?,?,?)",
    [
      pastMenu,
      previousSession,
      product,
      "dinner",
      sqlDate(new Date(Date.now() - 1)),
      7,
    ],
  );
  await exec(
    "INSERT INTO daily_menu (id,session_id,product_id,meal_id,cutoff_at,stock) VALUES (?,?,?,?,?,?)",
    [
      lateMenu,
      previousSession,
      product,
      "late",
      sqlDate(new Date(Date.now() + 3600000)),
      8,
    ],
  );
  await saveMenus(owner, {
    date: tomorrow,
    productId: product,
    meals: [{ mealId: "breakfast", stock: 5, salePrice: null, enabled: true }],
  });
  const [stockBefore] = await rows<any>(
    "SELECT stock FROM daily_menu WHERE id=?",
    [menu],
  );
  // Simulate a DB failure after writing the deletion marker. Every write rolls back.
  await setup.query(
    "CREATE TRIGGER reject_deletion BEFORE INSERT ON audit_logs FOR EACH ROW BEGIN IF NEW.action='product.deleted' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='fixture rollback'; END IF; END",
  );
  await assert.rejects(deleteChefProduct(owner, product), /fixture rollback/);
  assert.equal(
    (await rows<any>("SELECT active FROM products WHERE id=?", [product]))[0]
      .active,
    1,
  );
  assert.equal(
    (
      await rows("SELECT * FROM product_deletions WHERE product_id=?", [
        product,
      ])
    ).length,
    0,
  );
  await setup.query("DROP TRIGGER reject_deletion");
  const results = await Promise.all([
    deleteChefProduct(owner, product),
    deleteChefProduct(owner, product),
  ]);
  assert.equal(results.filter((r) => !r.alreadyDeleted).length, 1);
  assert.equal((await deleteChefProduct(owner, product)).alreadyDeleted, true);
  assert.equal(
    (await rows<any>("SELECT stock FROM daily_menu WHERE id=?", [menu]))[0]
      .stock,
    stockBefore.stock,
  );
  const historical = (
    await rows<any>("SELECT enabled,stock FROM daily_menu WHERE id=?", [
      pastMenu,
    ])
  )[0];
  assert.equal(historical.enabled, 1);
  assert.equal(historical.stock, 7);
  const overnight = (
    await rows<any>("SELECT enabled,stock FROM daily_menu WHERE id=?", [
      lateMenu,
    ])
  )[0];
  assert.equal(overnight.enabled, 0);
  assert.equal(overnight.stock, 8);
  assert.equal(
    (
      await rows(
        "SELECT * FROM daily_menu WHERE product_id=? AND cutoff_at>? AND enabled=TRUE",
        [product, sqlDate()],
      )
    ).length,
    0,
  );
  assert.equal(
    (
      await rows(
        "SELECT * FROM audit_logs WHERE action='product.deleted' AND entity_id=?",
        [product],
      )
    ).length,
    1,
  );
  assert.equal(
    (await rows<any>("SELECT active FROM products WHERE id=?", [p2]))[0].active,
    1,
  );
  assert.equal(
    (await chefOverview(owner)).products.some((p: any) => p.id === product),
    false,
  );
  assert.deepEqual(
    await cartAvailability({ menuIds: [menu, m2, preMenu.id, menu] }),
    { unavailableMenuIds: [menu, preMenu.id].sort() },
  );
  await assert.rejects(
    saveProduct(
      owner,
      {
        name: "Món QA",
        description: "Món kiểm thử",
        ingredients: "",
        price: 69000,
        imageUrl: image,
        prepMinutes: 25,
        active: true,
      },
      product,
    ),
    { code: "PRODUCT_DELETED" },
  );
  await assert.rejects(
    saveMenus(owner, {
      date: tomorrow,
      productId: product,
      meals: [{ mealId: "lunch", stock: 9, salePrice: null, enabled: true }],
    }),
    { code: "PRODUCT_DELETED" },
  );
  await assert.rejects(
    updateChefStock(owner, {
      id: menu,
      expectedStock: stockBefore.stock,
      stock: 20,
    }),
    { code: "PRODUCT_DELETED" },
  );
  await assert.rejects(
    saveChefSchedule(owner, {
      date: tomorrow,
      mealId: "lunch",
      state: "published",
      preorderEnabled: true,
    }),
    /ít nhất/,
  );
  await assert.rejects(quote(), { code: "PRODUCT_DELETED" });
  const orderCount = (await rows<any>("SELECT COUNT(*) n FROM orders"))[0].n;
  await assert.rejects(
    createOrder(buyer, { ...input, idempotencyKey: randomUUID() }),
    { code: "PRODUCT_DELETED" },
  );
  failRoute = true;
  await assert.rejects(
    createOrder(buyer, { ...input, idempotencyKey: randomUUID() }),
    { code: "PRODUCT_DELETED" },
  );
  assert.equal(
    (await createOrder(buyer, { ...input, idempotencyKey: attempt })).id,
    paid.id,
  );
  failRoute = false;
  assert.equal(
    (await rows<any>("SELECT COUNT(*) n FROM orders"))[0].n,
    orderCount,
  );
  assert.equal(
    (await createOrder(buyer, { ...input, idempotencyKey: attempt })).id,
    paid.id,
  );
  const current = await feed({ ...input, address: "QA" }, { limit: 1 });
  assert.deepEqual(
    current.dishes.map((d) => d.id),
    [p2],
  );
  assert.equal(current.hasMore, false);
  const paginationProducts: string[] = [];
  for (let i = 0; i < 12; i++) {
    const id = randomUUID();
    paginationProducts.push(id);
    await exec(
      "INSERT INTO products (id,chef_id,name,description,price,image_url,created_at) VALUES (?,?,?,?,?,?,?)",
      [id, chefId, "Phân trang " + i, "Món kiểm thử", 30000, image, sqlDate()],
    );
    await exec(
      "INSERT INTO daily_menu (id,session_id,product_id,meal_id,cutoff_at,stock) VALUES (?,?,?,?,?,?)",
      [
        randomUUID(),
        session,
        id,
        "lunch",
        sqlDate(new Date(Date.now() + 3600000)),
        5,
      ],
    );
  }
  const seen: string[] = [];
  for (let offset = 0; offset < 20; offset += 5) {
    const page = await feed(
      { ...input, address: "QA" },
      { chefId, offset, limit: 5 },
    );
    seen.push(...page.dishes.map((d) => d.id));
    if (!page.hasMore) break;
  }
  assert.equal(seen.length, 13);
  assert.equal(new Set(seen).size, 13);
  assert.ok(!seen.includes(product));
  for (const id of paginationProducts) await deleteChefProduct(owner, id);
  assert.equal(
    (await nearbyMapChefs({ ...input, address: "QA" })).chefs.some(
      (c) => c.id === chefId,
    ),
    true,
  );
  assert.deepEqual(
    await availableFavoriteIds(buyer.id, { ...input, address: "QA" }),
    [],
  );
  await assert.rejects(getProductReviews(product), { status: 404 });
  const adminQuery = new URLSearchParams({
    from: serviceDate(),
    to: serviceDate(),
    chef: chefId,
    status: "deleted",
    q: "Món QA",
  });
  const adminList = (await adminProductAnalytics("list", adminQuery)) as any;
  assert.deepEqual(
    adminList.products.map((p: any) => p.id),
    [product],
  );
  assert.ok(adminList.products[0].deleted_at);
  const summary = (await adminProductAnalytics("summary", adminQuery)) as any;
  const saved = JSON.stringify(await savedDeliveryPricing(paid.id));
  assert.equal((await payment(paid.id, 71000, "5001")).result, "PAID");
  assert.equal((await payment(paid.id, 71000, "5001")).result, "DUPLICATE");
  for (const target of ["PREPARING", "DELIVERING", "DELIVERED"])
    await transition(owner, paid.id, target);
  await transition(buyer, paid.id, "COMPLETED");
  const complete = await getOrder(paid.id, buyer);
  assert.equal(complete.total, before.total);
  assert.equal(complete.status, "COMPLETED");
  assert.equal(JSON.stringify(await savedDeliveryPricing(paid.id)), saved);
  const reorder = await getReorderOptions(buyer, paid.id, input);
  assert.equal(reorder.options[0].reason, "Món đã ngừng bán.");
  await transition(owner, manual.id, "ACCEPTED");
  assert.equal(
    (await getOrder(manual.id, buyer)).payment_status,
    "PAID_MANUAL",
  );
  assert.equal((await payment(pre.id, 81000)).result, "PAID");
  const oldClock = Date.now;
  const savedPre = await getOrder(pre.id, buyer);
  try {
    Date.now = () =>
      new Date(savedPre.delivery_starts_at!.replace(" ", "T") + "Z").getTime() +
      60000;
    for (const target of ["PREPARING", "DELIVERING", "DELIVERED"])
      await transition(owner, pre.id, target);
    await transition(buyer, pre.id, "COMPLETED");
    assert.equal((await getOrder(pre.id, buyer)).status, "COMPLETED");
  } finally {
    Date.now = oldClock;
  }
  await payment(cancel.id, 81000);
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
    81000,
  );
  await assert.rejects(transition(buyer, cancel.id, "CANCELLED", "Lặp lại"));
  await payment(partial.id, 10000);
  await exec("UPDATE orders SET expires_at=? WHERE id=?", [
    sqlDate(new Date(Date.now() - 1000)),
    partial.id,
  ]);
  await expireOrders();
  await expireOrders();
  assert.equal(
    (await getOrder(partial.id, buyer)).payment_status,
    "REFUND_PENDING",
  );
  assert.equal(
    (await rows<any>("SELECT active FROM products WHERE id=?", [product]))[0]
      .active,
    0,
  );
  assert.equal(
    (await rows<any>("SELECT enabled FROM daily_menu WHERE id=?", [menu]))[0]
      .enabled,
    0,
  );
  // Sold history and revenue are stable across a deletion and cache refresh.
  const reportParams = new URLSearchParams({
    from: serviceDate(),
    to: serviceDate(),
    chef: chefId,
    fresh: "1",
  });
  const history = (await adminProductAnalytics("summary", reportParams)) as any;
  assert.ok(history.metrics.servings >= 1);
  assert.equal(history.metrics.total, 1);
  const qMixed = await quote({ items: [{ menuId: m2, quantity: 1 }] });
  assert.equal(qMixed.total, 27000);
  await assert.rejects(
    quote({ items: [{ menuId: m2, quantity: 1 }], voucher: vcode }),
    /không áp dụng/i,
  );
  // A deletion while the route request is pending blocks the new checkout after its chef lock.
  const qY = await quote({ items: [{ menuId: m2, quantity: 1 }] });
  onRoute = async () => {
    await deleteChefProduct(owner, p2);
  };
  await assert.rejects(
    createOrder(buyer, {
      ...input,
      items: [{ menuId: m2, quantity: 1 }],
      expectedTotal: qY.total,
      expectedDeliveryFee: qY.deliveryFee,
      idempotencyKey: randomUUID(),
    }),
    { code: "PRODUCT_DELETED" },
  );
  assert.equal(
    (await nearbyMapChefs({ ...input, address: "QA" })).chefs.some(
      (c) => c.id === chefId,
    ),
    false,
  );
  // Recovery after restoring stock never restores a deletion.
  await exec("UPDATE daily_menu SET stock=99 WHERE id=?", [menu]);
  assert.equal(
    (await feed({ ...input, address: "QA" }, { productId: product })).dishes
      .length,
    0,
  );
  await assert.rejects(copyTomorrowMenu(owner), /chưa có món/i);
  // Different lock acquisition orders between delete, menu edits and copy cannot revive a product.
  await exec("UPDATE preorder_meals SET state='draft'");
  const p3 = randomUUID(),
    m3 = randomUUID();
  await exec(
    "INSERT INTO products (id,chef_id,name,description,price,image_url,created_at) VALUES (?,?,?,?,?,?,?)",
    [p3, chefId, "Món cạnh tranh", "Món cạnh tranh", 30000, image, sqlDate()],
  );
  await exec(
    "INSERT INTO daily_menu (id,session_id,product_id,meal_id,cutoff_at,stock) VALUES (?,?,?,?,?,?)",
    [m3, session, p3, "lunch", sqlDate(new Date(Date.now() + 24 * 3600000)), 4],
  );
  const concurrent = await Promise.allSettled([
    saveMenus(owner, {
      date: tomorrow,
      productId: p3,
      meals: [{ mealId: "lunch", stock: 3, salePrice: null, enabled: true }],
    }),
    copyTomorrowMenu(owner),
    deleteChefProduct(owner, p3),
  ]);
  assert.equal(concurrent[2].status, "fulfilled");
  for (const result of concurrent)
    if (result.status === "rejected")
      assert.ok(
        result.reason.code === "PRODUCT_DELETED" ||
          /chưa có món|không hợp lệ/i.test(result.reason.message),
      );
  assert.equal(
    (
      await rows(
        "SELECT id FROM daily_menu WHERE product_id=? AND enabled=TRUE",
        [p3],
      )
    ).length,
    0,
  );
  await assert.rejects(
    saveMenus(owner, {
      date: tomorrow,
      productId: p3,
      meals: [{ mealId: "lunch", stock: 3, salePrice: null, enabled: true }],
    }),
    { code: "PRODUCT_DELETED" },
  );
  await exec("UPDATE chefs SET status='suspended' WHERE id=?", [chefId]);
  await assert.rejects(deleteChefProduct(owner, product), { status: 403 });
  console.log(
    "PASS product deletion integration: rollback, concurrent delete/idempotency, permissions, menus/copy protections, catalog/favorites/map, cart groups, stale quote/order, payment/partial/duplicate, manual, preorder completion, refund/stock and admin history.",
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
