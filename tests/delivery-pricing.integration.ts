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
import { saveMenus } from "../src/lib/manage";

const original = new URL(process.env.DATABASE_URL!);
assert.equal(original.hostname, "127.0.0.1");
assert.equal(original.port, process.env.TEST_MYSQL_PORT || "3307");
const name = "tgbd_pricing_" + randomUUID().replaceAll("-", "");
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
  assert.equal((await quote()).deliveryFee, 15000);
  await save({ enabled: true, version: 0, bands });
  assert.equal((await chefDeliveryPricing(chefId)).version, 1);
  await assert.rejects(save({ enabled: true, version: 0, bands }), {
    code: "PRICING_CHANGED",
  });
  await assert.rejects(
    saveKitchenSettings(buyer, {
      ...settings,
      deliveryPricing: { enabled: true, version: 0, bands },
    }),
    { status: 403 },
  );
  await saveKitchenSettings(otherOwner, {
    ...settings,
    chefId,
    deliveryPricing: {
      enabled: true,
      version: 0,
      bands: [{ upToMeters: null, pricePerKm: 1000 }],
    },
  });
  assert.equal((await chefDeliveryPricing(chefId)).bands[0].pricePerKm, 5000);
  await saveKitchenSettings(owner, settings);
  assert.equal((await chefDeliveryPricing(chefId)).version, 1);
  await assert.rejects(save({ enabled: true, version: 1, bands: [] }));
  const q = await quote({ voucher: vcode });
  assert.equal(q.deliveryFee, 12000);
  assert.equal(q.total, 71000);
  const countBefore = (await rows<any>("SELECT COUNT(*) n FROM orders"))[0].n;
  for (const expected of [
    { expectedTotal: 71000 },
    { expectedTotal: 75000, expectedDeliveryFee: 12000 },
    { expectedTotal: 71000, expectedDeliveryFee: 16000 },
  ])
    await assert.rejects(
      createOrder(buyer, {
        ...input,
        voucher: vcode,
        idempotencyKey: randomUUID(),
        ...expected,
      }),
      { code: "QUOTE_CHANGED" },
    );
  assert.equal(
    (await rows<any>("SELECT COUNT(*) n FROM orders"))[0].n,
    countBefore,
  );
  assert.equal(
    (await rows<any>("SELECT stock FROM daily_menu WHERE id=?", [menu]))[0]
      .stock,
    30,
  );
  assert.equal(
    (
      await rows<any>("SELECT used_count FROM vouchers WHERE id=?", [voucher])
    )[0].used_count,
    0,
  );
  const attempt = randomUUID();
  const first = await createOrder(buyer, {
    ...input,
    voucher: vcode,
    expectedTotal: q.total,
    expectedDeliveryFee: q.deliveryFee,
    idempotencyKey: attempt,
  });
  const before = await savedDeliveryPricing(first.id);
  assert.equal(before.routeMeters, 2400);
  assert.equal(before.deliveryFee, 12000);
  const o = await getOrder(first.id, buyer);
  assert.equal(o.total, 71000);
  assert.equal(
    new URL(
      sepayQR({
        bankBin: o.bank_bin,
        accountNo: o.account_no,
        accountName: o.account_name,
        amount: o.total,
        content: o.transfer_content,
      }),
    ).searchParams.get("amount"),
    "71000",
  );
  failRoute = true;
  assert.equal(
    (await createOrder(buyer, { ...input, idempotencyKey: attempt })).id,
    first.id,
  );
  await assert.rejects(quote());
  failRoute = false;
  await exec("INSERT INTO sepay_integrations VALUES (?,?,TRUE,NULL,?,?)", [
    chefId,
    webhookKeyHash(hookKey),
    sqlDate(),
    sqlDate(),
  ]);
  // The first fixture predates enabling SePay, use a new automatic order.
  const auto = await create();
  assert.equal((await payment(auto.id, 60000)).result, "PARTIAL");
  const paidEvent = String(++txid);
  assert.equal((await payment(auto.id, 21000, paidEvent)).result, "PAID");
  assert.equal((await payment(auto.id, 21000, paidEvent)).result, "DUPLICATE");
  assert.equal((await getOrder(auto.id, buyer)).status, "ACCEPTED");
  const over = await create();
  assert.equal((await payment(over.id, 82000)).result, "OVERPAID");
  assert.equal(
    (await getOrder(over.id, buyer)).payment_status,
    "PAYMENT_REVIEW",
  );
  const updated = [bands[0], { upToMeters: 5000, pricePerKm: 10000 }];
  await save({ enabled: true, version: 1, bands: updated });
  assert.deepEqual(await savedDeliveryPricing(first.id), before);
  assert.equal((await getOrder(first.id, buyer)).total, 71000);
  await transition(owner, first.id, "ACCEPTED");
  await exec("UPDATE orders SET payment_confirmed_at=? WHERE id=?", [
    sqlDate(new Date(Date.now() - 11 * 60000)),
    first.id,
  ]);
  await transition(buyer, first.id, "CANCELLED", "Bếp không thể phục vụ");
  assert.equal(
    (
      await rows<any>(
        "SELECT amount FROM payment_exceptions WHERE order_id=?",
        [first.id],
      )
    )[0].amount,
    71000,
  );
  metres = 5001;
  await assert.rejects(quote(), { code: "OUTSIDE_PRICE_BANDS" });
  await save({
    enabled: true,
    version: 2,
    bands: [bands[0], { upToMeters: null, pricePerKm: 6000 }],
  });
  assert.equal((await quote()).deliveryFee, 28000);
  await assert.rejects(quote({ lat: 11 }), /bán kính/);
  metres = 0;
  assert.equal((await quote()).deliveryFee, 0);
  const zeroRoute = await create();
  assert.equal((await getOrder(zeroRoute.id, buyer)).route_distance_km, 0);
  assert.equal((await savedDeliveryPricing(zeroRoute.id)).routeMeters, 0);
  await exec("UPDATE vouchers SET discount_amount=69000 WHERE id=?", [voucher]);
  await assert.rejects(create({ voucher: vcode }), { code: "ZERO_TOTAL" });
  metres = 2400;
  // A price change while Goong is running is checked after the chef lock.
  const oldQuote = await quote();
  onRoute = async () => {
    await save({ enabled: true, version: 3, bands: updated });
  };
  await assert.rejects(
    createOrder(buyer, {
      ...input,
      expectedTotal: oldQuote.total,
      expectedDeliveryFee: oldQuote.deliveryFee,
      idempotencyKey: randomUUID(),
    }),
    { code: "QUOTE_CHANGED" },
  );
  // Published tomorrow menus use the identical fee, regardless of quantities.
  const tomorrow = nextServiceDate();
  await saveMenus(owner, {
    date: tomorrow,
    productId: product,
    meals: [{ mealId: "lunch", stock: 10, salePrice: null, enabled: true }],
  });
  await saveChefSchedule(owner, {
    date: tomorrow,
    mealId: "lunch",
    state: "published",
    preorderEnabled: true,
  });
  const schedules = await chefSchedules(owner, tomorrow);
  const tomorrowMenu = (
    await rows<any>(
      "SELECT dm.id FROM daily_menu dm JOIN kitchen_sessions k ON k.id=dm.session_id WHERE k.chef_id=? AND k.service_date=?",
      [chefId, tomorrow],
    )
  )[0].id;
  const slot = schedules.schedules.find((s: any) => s.meal_id === "lunch")!
    .slots[0];
  const scheduled = {
    items: [{ menuId: tomorrowMenu, quantity: 2 }],
    serviceDate: tomorrow,
    expectedPreorder: true,
    deliverySlotId: slot.id,
  };
  const prequote = await quote(scheduled);
  assert.equal(prequote.subtotal, 138000);
  assert.equal(prequote.deliveryFee, 14000);
  const pre = await create(scheduled);
  await payment(pre.id, 152000);
  assert.equal((await getOrder(pre.id, buyer)).was_preorder, 1);
  assert.equal((await getOrder(pre.id, buyer)).status, "ACCEPTED");
  await save({ enabled: false, version: 4 });
  failRoute = true;
  assert.equal((await quote()).deliveryFee, 15000);
  const fixed = await create();
  assert.equal((await savedDeliveryPricing(fixed.id)).source, "platform");
  assert.equal((await savedDeliveryPricing(pre.id)).deliveryFee, 14000);
  assert.equal((await chefDeliveryPricing(chefId)).bands[1].pricePerKm, 10000);
  await exec("UPDATE chefs SET status='suspended' WHERE id=?", [chefId]);
  await assert.rejects(saveKitchenSettings(owner, settings), { status: 403 });
  console.log(
    "PASS delivery pricing integration: migration repeat, ownership/version, 2.4km, quote guard/rollback, snapshots, QR, partial/duplicate/overpayment, refund, route failures/zero/limits, preorder, legacy and concurrent settings.",
  );
} finally {
  globalThis.fetch = originalFetch;
  if (originalKey === undefined) delete process.env.GOONG_API_KEY;
  else process.env.GOONG_API_KEY = originalKey;
  if (createdDB) {
    await pool().end();
    await setup.query(`DROP DATABASE \`${name}\``);
  }
  await setup.end();
}
