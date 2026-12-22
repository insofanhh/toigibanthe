import assert from "node:assert/strict";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { exec, rows, pool, sqlDate } from "../src/lib/db";
import { serviceDate, parseUTC, type Actor } from "../src/lib/domain";
import {
  ensureDeliveryPricingSchema,
  saveKitchenSettings,
  chefDeliveryPricing,
} from "../src/lib/delivery-pricing-store";
import { saveMenus } from "../src/lib/manage";
import { saveChefSchedule, chefSchedules } from "../src/lib/preorders";
import { nextServiceDate } from "../src/lib/preorder-domain";
import { generateWebhookKey, webhookKeyHash } from "../src/lib/sepay-config";
import { ensureSePaySchema } from "../src/lib/sepay-schema";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.TEST_BASE_URL || "http://127.0.0.1:3210";
const dbURL = new URL(process.env.DATABASE_URL!);
assert.equal(dbURL.hostname, "127.0.0.1");
assert.equal(dbURL.port, "3328");
assert.ok(dbURL.pathname.startsWith("/qa_"));
assert.equal(new URL(base).hostname, "127.0.0.1");
assert.ok(
  process.env.TEST_GOONG_STUB_FILE,
  "Start the test server with the Goong preload fixture",
);
const routeFile = process.env.TEST_GOONG_STUB_FILE!;
const offsetFile = process.env.TEST_CLOCK_OFFSET_FILE;
const originalOffset = offsetFile ? await readFile(offsetFile, "utf8") : null;
const realDate = Date;
let offset =
  Date.parse((await (await fetch(base + "/api/clock")).json()).serverNow) -
  realDate.now();
globalThis.Date = class extends realDate {
  constructor(...args: any[]) {
    if (args.length) super(args[0]);
    else super(realDate.now() + offset);
  }
  static now() {
    return realDate.now() + offset;
  }
} as DateConstructor;
const actors = ["chef", "user"].map((role, i): Actor => ({
  id: randomUUID(),
  name: "Phí giao QA " + i,
  email: randomUUID() + "@pricing.invalid",
  phone: "0901234567",
  role: role as Actor["role"],
  active: 1,
}));
const [owner, buyer] = actors,
  chefId = randomUUID(),
  product = randomUUID(),
  menu = randomUUID(),
  session = randomUUID(),
  voucher = randomUUID();
const settings = {
  address: "Địa chỉ bếp kiểm thử",
  area: "Phường kiểm thử",
  lat: 10,
  lng: 106,
  radiusKm: 5,
  bio: "",
};
const location = {
  address: "Địa chỉ nhận món kiểm thử",
  lat: 10.001,
  lng: 106,
};
const vcode = (
  "B" + randomUUID().replaceAll("-", "").slice(0, 12)
).toUpperCase();
const group = "pricing-now",
  preGroup = "pricing-tomorrow";
const errors: string[] = [];
const orders: string[] = [];
let browser: any,
  p: any,
  k: any,
  tx = 9000000;
let unblockQuote = () => {};
const output = process.env.TEST_OUTPUT || ".local/delivery-pricing-check";
await mkdir(output, { recursive: true });
async function route(value: any) {
  await writeFile(routeFile, JSON.stringify(value));
}
async function navigate(page: any, path: string) {
  await page.goto(base + path);
  await page.waitForFunction(
    () => !document.querySelector(".nav-transition-exit"),
  );
}
async function context(actor: Actor) {
  const token = randomBytes(32).toString("base64url");
  await exec("INSERT INTO sessions VALUES (?,?,?)", [
    createHash("sha256").update(token).digest("hex"),
    actor.id,
    sqlDate(new Date(Date.now() + 86400000 * 3)),
  ]);
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    timezoneId: "Asia/Ho_Chi_Minh",
    reducedMotion: "reduce",
  });
  await context.addCookies([
    {
      name: "tgbd_session",
      value: token,
      url: base,
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.clock.setSystemTime(new Date());
  page.on("pageerror", (e: Error) => errors.push(e.message));
  await context.addInitScript(
    (loc: any) => localStorage.setItem("tgbd-location", JSON.stringify(loc)),
    location,
  );
  return page;
}
async function call(page: any, path: string, body: any) {
  return page.evaluate(
    async ({ path, body }: any) => {
      const r = await fetch("/api/" + path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      return { status: r.status, json: await r.json() };
    },
    { path, body },
  );
}
function quoteResponse(page: any) {
  return page.waitForResponse(
    (r: any) =>
      new URL(r.url()).pathname === "/api/orders/quote" && r.status() === 200,
  );
}
async function complete(id: string) {
  await navigate(k, "/chef?tab=orders&order=" + id);
  await k.getByRole("button", { name: "Bắt đầu nấu", exact: true }).click();
  await k.getByRole("button", { name: "Bắt đầu giao", exact: true }).click();
  await k.getByRole("button", { name: "Báo đã giao", exact: true }).click();
  await k
    .getByRole("button", { name: "Báo đã giao", exact: true })
    .last()
    .click();
  await navigate(p, "/orders/" + id);
  await p.getByRole("button", { name: "Đã nhận món", exact: true }).click();
  await p.getByRole("heading", { name: "Hoàn thành", exact: true }).waitFor();
}
try {
  await ensureDeliveryPricingSchema();
  await ensureSePaySchema();
  for (const a of actors)
    await exec(
      "INSERT INTO users (id,name,email,phone,password_hash,role,created_at) VALUES (?,?,?,?,?,?,?)",
      [a.id, a.name, a.email, a.phone, "fixture", a.role, sqlDate()],
    );
  await exec(
    "INSERT INTO chefs (id,user_id,name,bio,address,area,lat,lng,status,radius_km,bank_bin,bank_name,account_no,account_name,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    [
      chefId,
      owner.id,
      "Bếp phí giao QA",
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
    [
      product,
      chefId,
      "Món phí giao QA",
      "Món kiểm thử",
      69000,
      "/icon.svg",
      sqlDate(),
    ],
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
      sqlDate(new Date(Date.now() + 18 * 3600000)),
      20,
    ],
  );
  await exec("INSERT INTO vouchers VALUES (?,?,?,?,?,?,?,?,?,TRUE)", [
    voucher,
    vcode,
    "Voucher phí QA",
    chefId,
    10000,
    0,
    20,
    0,
    sqlDate(new Date(Date.now() + 3 * 86400000)),
  ]);
  const hookKey = generateWebhookKey();
  await exec("INSERT INTO sepay_integrations VALUES (?,?,TRUE,NULL,?,?)", [
    chefId,
    webhookKeyHash(hookKey),
    sqlDate(),
    sqlDate(),
  ]);
  async function pay(id: string, amount: number) {
    const [o] = await rows<any>("SELECT * FROM orders WHERE id=?", [id]);
    const r = await fetch(base + "/api/webhooks/sepay/" + chefId, {
      method: "POST",
      headers: {
        authorization: "Apikey " + hookKey,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        id: String(++tx),
        gateway: "Vietcombank",
        accountNumber: o.account_no,
        transactionDate: sqlDate(new Date(Date.now() + 7 * 3600000)).slice(
          0,
          19,
        ),
        content: o.transfer_content,
        transferType: "in",
        transferAmount: amount,
        referenceCode: "B" + tx,
      }),
    });
    assert.equal(r.status, 200);
    return r.json();
  }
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
  const data = await chefSchedules(owner, tomorrow);
  const s = data.schedules.find((s: any) => s.meal_id === "lunch")!,
    slot = s.slots[0];
  const [preMenu] = await rows<any>(
    "SELECT dm.* FROM daily_menu dm JOIN kitchen_sessions k ON dm.session_id=k.id WHERE k.chef_id=? AND k.service_date=?",
    [chefId, tomorrow],
  );
  const dish = {
    id: product,
    menuId: menu,
    chefId,
    chefName: "Bếp phí giao QA",
    name: "Món phí giao QA",
    image: "/icon.svg",
    chefAvatar: "/icon.svg",
    price: 69000,
    originalPrice: 69000,
    stock: 20,
    meal: "lunch",
    mode: "REGULAR",
    serviceDate: serviceDate(),
    cutoffAt: new Date(Date.now() + 18 * 3600000).toISOString(),
    slots: [],
    prepMinutes: 25,
    rating: 0,
    ratingCount: 0,
    distance: 0.1,
    liked: false,
  };
  const preDish = {
    ...dish,
    menuId: preMenu.id,
    mode: "PREORDER",
    serviceDate: tomorrow,
    scheduleId: s.id,
    deliverySlotId: slot.id,
    deliveryStartsAt: slot.startsAt,
    deliveryEndsAt: slot.endsAt,
    opensAt: s.opens_at,
    cutoffAt: s.cutoff_at,
    slots: s.slots,
  };
  await route({ metres: 2400 });
  browser = await chromium.launch({
    channel: "msedge",
    headless: true,
    args: ["--disable-gpu", "--renderer-process-limit=2"],
  });
  k = await context(owner);
  p = await context(buyer);
  await navigate(k, "/chef?tab=settings");
  await k.getByText("Địa chỉ, vùng giao và phí", { exact: true }).click();
  await k.getByRole("combobox", { name: "Cách tính phí giao" }).click();
  await k.getByRole("option", { name: "Tự đặt giá", exact: true }).click();
  for (const width of [320, 390]) {
    await k.setViewportSize({ width, height: 844 });
    await k.getByLabel("Khoảng cách tính thử").fill("2.4");
    assert.equal(
      await k.locator(".delivery-price-preview output").textContent(),
      "12.000đ",
    );
    assert.ok(
      await k.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  }
  await k.getByLabel("Mốc cuối vùng 1", { exact: true }).fill("");
  assert.equal(
    await k
      .getByRole("button", { name: "Lưu cài đặt", exact: true })
      .isDisabled(),
    true,
  );
  await k.getByLabel("Mốc cuối vùng 1", { exact: true }).fill("2,0");
  await k.getByLabel("Đơn giá vùng 1", { exact: true }).fill("-1");
  assert.equal(
    await k
      .getByRole("button", { name: "Lưu cài đặt", exact: true })
      .isDisabled(),
    true,
  );
  await k.getByLabel("Đơn giá vùng 1", { exact: true }).fill("5000");
  const saved = k.waitForResponse(
    (r: any) => r.url().endsWith("/api/chef/settings") && r.status() === 200,
  );
  await k.getByRole("button", { name: "Lưu cài đặt", exact: true }).click();
  await saved;
  assert.equal((await chefDeliveryPricing(chefId)).enabled, true);
  await k.screenshot({ path: output + "/chef-settings.png", fullPage: true });
  await navigate(p, "/cart");
  await p.evaluate(
    (cart: any) => localStorage.setItem("tgbd-cart", JSON.stringify(cart)),
    [
      { dish, quantity: 1, groupId: group },
      { dish: preDish, quantity: 2, groupId: preGroup },
    ],
  );
  await route({ fail: true });
  await navigate(p, "/checkout?group=" + group);
  await p
    .getByText("Không lấy được thông tin bản đồ. Vui lòng thử lại.", {
      exact: false,
    })
    .waitFor();
  assert.equal(
    await p.locator(".user-bottom-action button").isDisabled(),
    true,
  );
  await route({ metres: 2400 });
  let ready = quoteResponse(p);
  await p.getByRole("button", { name: "Thử lại", exact: true }).click();
  await ready;
  let releaseOld: () => void = () => {};
  let held: () => void = () => {};
  const started = new Promise<void>((resolve) => {
    held = resolve;
  });
  const release = new Promise<void>((resolve) => {
    releaseOld = resolve;
    unblockQuote = resolve;
  });
  let holdOnce = true;
  await p.route("**/api/orders/quote", async (r: any) => {
    const response = await r.fetch();
    if (holdOnce && r.request().postDataJSON().voucher === vcode) {
      holdOnce = false;
      held();
      await release;
    }
    await r.fulfill({ response });
  });
  await p.getByRole("button", { name: "Mã giảm giá", exact: true }).click();
  await p.locator("[name=voucher]").fill(vcode);
  await p.getByRole("button", { name: "Áp dụng mã", exact: true }).click();
  let waitTimer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      started,
      new Promise<never>((_, reject) => {
        waitTimer = setTimeout(
          () => reject(Error("The delayed quote did not start")),
          15000,
        );
      }),
    ]);
  } finally {
    clearTimeout(waitTimer);
  }
  await p.getByRole("button", { name: vcode, exact: true }).click();
  ready = quoteResponse(p);
  await p.getByRole("button", { name: "Bỏ mã đang dùng", exact: true }).click();
  assert.equal((await (await ready).json()).total, 81000);
  releaseOld();
  await p.waitForTimeout(150);
  assert.ok(
    (await p.locator(".summary-total").innerText()).includes("81.000đ"),
  );
  await p.unroute("**/api/orders/quote");
  console.log(
    "PASS map failure/retry and late quote response cannot replace the newer total",
  );
  await p.getByRole("button", { name: "Mã giảm giá", exact: true }).click();
  await p.locator("[name=voucher]").fill(vcode);
  ready = quoteResponse(p);
  await p.getByRole("button", { name: "Áp dụng mã", exact: true }).click();
  const initial = await (await ready).json();
  assert.equal(initial.total, 71000);
  assert.equal(initial.deliveryFee, 12000);
  await p.locator(".delivery-fee-breakdown summary").click();
  await p
    .locator(".delivery-fee-breakdown")
    .getByText("12.400đ", { exact: true })
    .waitFor();
  await p.screenshot({ path: output + "/checkout.png", fullPage: true });
  const created = p.waitForResponse(
    (r: any) =>
      new URL(r.url()).pathname === "/api/orders" &&
      r.request().method() === "POST",
  );
  await p.locator(".user-bottom-action button").click();
  const first = (await (await created).json()).id;
  assert.ok(first);
  orders.push(first);
  await p.waitForURL("**/orders/" + first);
  await p.locator(".payment-qr img").waitFor();
  assert.equal(
    new URL(
      await p.locator(".payment-qr img").getAttribute("src"),
    ).searchParams.get("amount"),
    "71000",
  );
  assert.equal(
    (
      await p.evaluate(() =>
        JSON.parse(localStorage.getItem("tgbd-cart") || "[]"),
      )
    ).length,
    1,
  );
  assert.equal((await pay(first, 60000)).result, "PARTIAL");
  assert.equal((await pay(first, 11000)).result, "PAID");
  await complete(first);
  console.log(
    "PASS UI chef settings 320/390, 71.000đ quote/order/QR, two bank receipts and completed immediate order",
  );

  ready = quoteResponse(p);
  await navigate(p, "/checkout?group=" + preGroup);
  const preorderQuote = await (await ready).json();
  assert.equal(preorderQuote.total, 150000);
  // Change the chef's rates while the customer's older quote is still on screen.
  const pricing = await chefDeliveryPricing(chefId);
  await saveKitchenSettings(owner, {
    ...settings,
    deliveryPricing: {
      enabled: true,
      version: pricing.version,
      bands: [
        { upToMeters: 2000, pricePerKm: 5000 },
        { upToMeters: 5000, pricePerKm: 10000 },
      ],
    },
  });
  const rejected = p.waitForResponse(
    (r: any) =>
      new URL(r.url()).pathname === "/api/orders" && r.status() === 409,
  );
  ready = quoteResponse(p);
  await p.locator(".user-bottom-action button").click();
  await rejected;
  const updated = await (await ready).json();
  assert.equal(updated.deliveryFee, 14000);
  assert.equal(updated.total, 152000);
  const confirmation = p.getByRole("checkbox", { name: /Giá đã thay đổi/ });
  await confirmation.waitFor();
  assert.equal(
    await p.locator(".user-bottom-action button").isDisabled(),
    true,
  );
  await confirmation.check();
  const preCreated = p.waitForResponse(
    (r: any) =>
      new URL(r.url()).pathname === "/api/orders" && r.status() === 200,
  );
  await p.locator(".user-bottom-action button").click();
  const preorder = (await (await preCreated).json()).id;
  assert.ok(preorder);
  orders.push(preorder);
  await p.waitForURL("**/orders/" + preorder);
  await pay(preorder, 152000);
  assert.equal(
    (await rows<any>("SELECT total FROM orders WHERE id=?", [preorder]))[0]
      .total,
    152000,
  );
  assert.equal(
    (
      await p.evaluate(() =>
        JSON.parse(localStorage.getItem("tgbd-cart") || "[]"),
      )
    ).length,
    0,
  );
  if (offsetFile) {
    offset = parseUTC(slot.startsAt).getTime() + 2000 - realDate.now();
    await writeFile(offsetFile, String(offset));
    await new Promise((r) => setTimeout(r, 300));
    await p.clock.setSystemTime(new Date());
    await k.clock.setSystemTime(new Date());
    await complete(preorder);
    assert.equal(
      (
        await rows<any>("SELECT delivery_fee FROM orders WHERE id=?", [
          preorder,
        ])
      )[0].delivery_fee,
      14000,
    );
  }
  console.log(
    "PASS preorder: fee changed guard, explicit confirmation, one fee for two portions, saved amount through service-day rollover",
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS real local APIs and MySQL, mocked Goong and bank webhook, no real bank transfer or push",
  );
} catch (error) {
  for (const [role, page] of [
    ["chef", k],
    ["user", p],
  ] as const) {
    if (!page) continue;
    await page.screenshot({
      path: output + "/" + role + "-failure.png",
      fullPage: true,
    });
    console.log(
      role,
      await page.evaluate(() =>
        Array.from(document.querySelectorAll("body *"))
          .filter((e) => e.getBoundingClientRect().right > innerWidth + 1)
          .slice(0, 12)
          .map((e) => ({
            tag: e.tagName,
            cls: e.className,
            width: e.getBoundingClientRect().width,
            text: e.textContent?.slice(0, 55),
          })),
      ),
    );
  }
  throw error;
} finally {
  unblockQuote();
  await browser?.close();
  if (originalOffset !== null) await writeFile(offsetFile!, originalOffset);
  await route({ metres: 2400 });
  const created = await rows<{ id: string }>(
    "SELECT id FROM orders WHERE chef_id=?",
    [chefId],
  );
  for (const o of created) {
    await exec(
      "DELETE c FROM notification_context c JOIN notifications n ON n.id=c.notification_id WHERE c.order_id=?",
      [o.id],
    );
    for (const table of [
      "order_delivery_pricing",
      "order_delivery_reminders",
      "order_delivery",
      "order_items",
      "order_events",
      "payment_request_details",
      "payment_exceptions",
      "sepay_order_settings",
      "voucher_redemptions",
      "reviews",
      "analytics_order_context",
    ])
      await exec("DELETE FROM " + table + " WHERE order_id=?", [o.id]);
    await exec("DELETE FROM orders WHERE id=?", [o.id]);
  }
  await exec("DELETE FROM sepay_transaction_details WHERE chef_id=?", [chefId]);
  await exec("DELETE FROM sepay_transactions WHERE chef_id=?", [chefId]);
  await exec("DELETE FROM sepay_integrations WHERE chef_id=?", [chefId]);
  await exec("DELETE FROM chef_delivery_pricing WHERE chef_id=?", [chefId]);
  await exec(
    "DELETE s FROM delivery_slots s JOIN preorder_meals pm ON pm.id=s.schedule_id JOIN kitchen_sessions k ON k.id=pm.session_id WHERE k.chef_id=?",
    [chefId],
  );
  await exec(
    "DELETE pm FROM preorder_meals pm JOIN kitchen_sessions k ON k.id=pm.session_id WHERE k.chef_id=?",
    [chefId],
  );
  await exec(
    "DELETE dm FROM daily_menu dm JOIN kitchen_sessions k ON k.id=dm.session_id WHERE k.chef_id=?",
    [chefId],
  );
  await exec("DELETE FROM kitchen_sessions WHERE chef_id=?", [chefId]);
  for (const table of ["products", "vouchers"])
    await exec("DELETE FROM " + table + " WHERE chef_id=?", [chefId]);
  await exec("DELETE FROM chefs WHERE id=?", [chefId]);
  for (const a of actors) {
    await exec(
      "DELETE c FROM notification_context c JOIN notifications n ON n.id=c.notification_id WHERE n.user_id=?",
      [a.id],
    );
    for (const table of ["notifications", "sessions"])
      await exec("DELETE FROM " + table + " WHERE user_id=?", [a.id]);
    await exec(
      "DELETE r FROM outbox_receipts r JOIN realtime_outbox o ON o.id=r.event_id WHERE o.user_id=?",
      [a.id],
    );
    await exec("DELETE FROM realtime_outbox WHERE user_id=?", [a.id]);
    await exec("DELETE FROM audit_logs WHERE actor_id=?", [a.id]);
    await exec("DELETE FROM analytics_events WHERE user_id=?", [a.id]);
    await exec("DELETE FROM users WHERE id=?", [a.id]);
  }
  await pool().end();
  globalThis.Date = realDate;
}
