import { ensureToppingSchema } from "../src/lib/topping-schema";
import assert from "node:assert/strict";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { exec, rows, pool, sqlDate } from "../src/lib/db";
import { serviceDate, parseUTC, type Actor } from "../src/lib/domain";
import {
  ensureDeliveryPricingSchema,
  saveKitchenSettings,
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
const errors: string[] = [];
let browser: any,
  p: any,
  k: any,
  tx = 9000000;
const output = process.env.TEST_OUTPUT || ".local/toppings-check";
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
function quoteResponse(page: any) {
  return page.waitForResponse(
    (r: any) =>
      new URL(r.url()).pathname === "/api/orders/quote" && r.status() === 200,
  );
}
async function complete(id: string) {
  await navigate(k, "/chef?tab=orders&order=" + id);
  await k
    .locator(".chef-detail-items")
    .getByText(/Bò thêm/)
    .waitFor();
  await k.screenshot({
    path: output + "/" + id + "-kitchen.png",
    fullPage: true,
  });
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
  assert.ok(offsetFile);
  offset = Date.parse(serviceDate() + "T10:30:00+07:00") - realDate.now();
  await writeFile(offsetFile, String(offset));
  await new Promise((r) => setTimeout(r, 350));
  await ensureToppingSchema();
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
      "https://images.unsplash.com/photo-1511690743698-d9d85f2fbf38",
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
  await route({ metres: 2400 });
  browser = await chromium.launch({
    channel: "msedge",
    headless: true,
    args: ["--disable-gpu", "--renderer-process-limit=2"],
  });
  k = await context(owner);
  p = await context(buyer);

  await saveKitchenSettings(owner, {
    ...settings,
    deliveryPricing: {
      enabled: true,
      version: 0,
      bands: [
        { upToMeters: 2000, pricePerKm: 5000 },
        { upToMeters: 5000, pricePerKm: 6000 },
      ],
    },
  });
  const btn = (page: any, name: string) =>
    page.getByRole("button", { name, exact: true });
  await navigate(k, "/chef?tab=products");
  await btn(k, "Chỉnh sửa Món phí giao QA").click();
  for (const [i, n, v] of [
    [1, "Bò thêm", "15000"],
    [2, "Trứng", "5000"],
    [3, "Rau", "0"],
  ] as const) {
    await btn(k, "Thêm topping").click();
    await k.getByLabel("Tên topping " + i).fill(n);
    await k.getByLabel("Giá topping " + i).fill(v);
  }
  await k.getByLabel("Tên topping 3").fill(" TRỨNG ");
  await btn(k, "Lưu món").click();
  await k.getByText("Tên topping bị trùng.", { exact: true }).first().waitFor();
  assert.equal(await k.getByLabel("Giá topping 1").inputValue(), "15000");
  await k.getByLabel("Tên topping 3").fill("Rau");
  await k.screenshot({ path: output + "/edit.png" });
  const saved = k.waitForResponse((r: any) =>
    r.url().endsWith("chef/products/" + product),
  );
  await btn(k, "Lưu món").click();
  const result = await saved;
  assert.equal(result.status(), 200, await result.text());
  console.log("PASS chef saves three toppings");
  await navigate(k, "/chef?tab=menu&day=tomorrow");
  await btn(k, "Topping · 3/3 đang bán").click();
  const mealSwitch = k.getByRole("switch", { name: /Bò thêm/ });
  const changeStock = async () => {
    const next = k.waitForResponse(
      (r: any) =>
        r.url().endsWith("/toppings") && r.request().method() === "PATCH",
    );
    await mealSwitch.click();
    const result = await next;
    assert.equal(result.status(), 200, await result.text());
  };
  await changeStock();
  await k.screenshot({ path: output + "/meal.png" });
  await navigate(p, "/dishes/" + product);
  const add = p.locator(".dish-order-actions button").first();
  await p.route("**/api/menus/*/toppings", (r: any) => r.abort(), { times: 1 });
  await add.click();
  await p.getByText(/Chưa tải được topping/).waitFor();
  assert.ok(
    await p.getByRole("button", { name: /Tiếp tục không topping/ }).isEnabled(),
  );
  await btn(p, "Thử lại").click();
  const dialog = p.getByRole("dialog");
  const tick = (name: string) =>
    dialog.getByRole("checkbox", { name: new RegExp(name) }).check();
  const confirm = () => dialog.locator(".menu-choice-submit").click();
  await tick("Bò thêm");
  await tick("Trứng");
  for (const width of [320, 390, 440, 768, 1280]) {
    await p.setViewportSize({ width, height: 844 });
    assert.ok(
      await p.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          Array.from(document.querySelectorAll("dialog[open]")).every(
            (e) => e.scrollWidth <= e.clientWidth + 1,
          ),
      ),
    );
    await p.screenshot({ path: output + "/choose-" + width + ".png" });
  }
  await p.setViewportSize({ width: 390, height: 844 });
  await dialog.getByText("89.000đ", { exact: true }).waitFor();
  await confirm();
  await add.click();
  await confirm();
  await navigate(p, "/cart");
  await p.getByText("158.000đ", { exact: true }).first().waitFor();
  assert.equal(await p.locator(".cart-item").count(), 2);
  await navigate(k, "/chef?tab=menu&day=today");
  await btn(k, "Topping · 3/3 đang bán").click();
  await changeStock();
  await p.evaluate(() => window.dispatchEvent(new Event("focus")));
  await btn(p, "Bỏ topping hết").waitFor();
  assert.ok(await p.locator(".user-bottom-action button").isDisabled());
  await btn(p, "Bỏ topping hết").click();
  await p.getByText("143.000đ", { exact: true }).first().waitFor();
  await changeStock();
  await btn(p, "Sửa").first().click();
  await tick("Bò thêm");
  await confirm();
  await p.getByText("158.000đ", { exact: true }).first().waitFor();
  console.log(
    "PASS sold-out cart blocked, removing just beef kept egg and subsequent restock worked",
  );
  await btn(p, "Sửa").first().click();
  await dialog.getByText("Bò thêm", { exact: true }).waitFor();
  await p.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await p.reload();
  await p.getByText("158.000đ", { exact: true }).first().waitFor();
  await btn(p, "Sửa").last().click();
  await tick("Trứng");
  await tick("Bò thêm");
  await confirm();
  await p.getByText("178.000đ", { exact: true }).first().waitFor();
  assert.equal(await p.locator(".cart-item").count(), 1);
  await btn(p, "Giảm số lượng").click();
  await btn(p, "Thêm phần khác").click();
  await dialog.getByText("Bò thêm", { exact: true }).waitFor();
  assert.equal(
    await dialog.getByRole("checkbox", { checked: true }).count(),
    0,
  );
  await confirm();
  await p.getByText("158.000đ", { exact: true }).first().waitFor();
  await p.screenshot({ path: output + "/cart.png", fullPage: true });
  await exec(
    "UPDATE product_toppings SET price=16000 WHERE name=? AND product_id=?",
    ["Bò thêm", product],
  );
  const updated = quoteResponse(p);
  await p.locator(".user-bottom-action a").click();
  assert.equal((await (await updated).json()).total, 171000);
  const acceptance = p.getByRole("checkbox", { name: /Giá đã thay đổi/ });
  await acceptance.waitFor();
  assert.ok(await p.locator(".user-bottom-action button").isDisabled());
  await acceptance.check();
  assert.ok(await p.locator(".user-bottom-action button").isEnabled());
  await exec(
    "UPDATE product_toppings SET price=15000 WHERE name=? AND product_id=?",
    ["Bò thêm", product],
  );
  await p
    .locator(".checkout-line")
    .first()
    .getByText("Sửa", { exact: true })
    .click();
  await dialog.getByText("Bò thêm", { exact: true }).waitFor();
  assert.equal(
    await dialog.getByRole("checkbox", { checked: true }).count(),
    2,
  );
  await p.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await p.goBack();
  await p.locator(".checkout-line").first().waitFor();
  assert.ok(
    await p.evaluate(
      () => getComputedStyle(document.body).overflow !== "hidden",
    ),
  );
  await navigate(p, "/cart");
  async function checkout(amount: number, voucher: boolean) {
    const ready = quoteResponse(p);
    await p.locator(".user-bottom-action a").click();
    const quote = await (await ready).json();
    assert.equal(quote.total, amount + (voucher ? 10000 : 0));
    if (voucher) {
      await btn(p, "Mã giảm giá").click();
      await p.locator("[name=voucher]").fill(vcode);
      const fresh = quoteResponse(p);
      await btn(p, "Áp dụng mã").click();
      assert.equal((await (await fresh).json()).total, amount);
    }
    await p.screenshot({
      path: output + "/checkout-" + amount + ".png",
      fullPage: true,
    });
    let id: string;
    if (voucher) {
      // Let the API commit the order, then lose the response in transit.
      let committed = "";
      await p.route(
        "**/api/orders",
        async (r: any) => {
          const response = await r.fetch();
          committed = (await response.json()).id;
          await r.abort();
        },
        { times: 1 },
      );
      await p.locator(".user-bottom-action button").click();
      await btn(p, "Kiểm tra đơn vừa tạo").click();
      assert.ok(committed);
      id = committed;
      assert.equal(
        (await rows<any>("SELECT id FROM orders WHERE chef_id=?", [chefId]))
          .length,
        1,
      );
    } else {
      const created = p.waitForResponse(
        (r: any) =>
          new URL(r.url()).pathname === "/api/orders" &&
          r.request().method() === "POST",
      );
      await p.locator(".user-bottom-action button").click();
      const response = await created;
      assert.equal(response.status(), 200, await response.text());
      id = (await response.json()).id;
    }
    await p.waitForURL("**/orders/" + id);
    await p.locator(".payment-qr img").waitFor();
    assert.equal(
      new URL(
        await p.locator(".payment-qr img").getAttribute("src"),
      ).searchParams.get("amount"),
      String(amount),
    );
    assert.equal((await pay(id, amount)).result, "PAID");
    return id;
  }
  const first = await checkout(160000, true);
  await complete(first);
  await p.getByRole("radio", { name: "5 sao" }).click();
  await p.getByLabel("Nhận xét").fill("Đúng topping đã đặt");
  await btn(p, "Gửi đánh giá").click();
  await p.getByText(/Đã gửi đánh giá 5/).waitFor();
  assert.equal(
    (await rows<any>("SELECT * FROM reviews WHERE order_id=?", [first])).length,
    1,
  );
  await p
    .locator(".order-reorder-item")
    .filter({ hasText: "Bò thêm" })
    .getByRole("button")
    .click();
  await p.waitForURL("**/dishes/" + product + "?**");
  await add.click();
  await dialog.getByText("Bò thêm", { exact: true }).waitFor();
  assert.equal(
    await dialog.getByRole("checkbox", { checked: true }).count(),
    2,
  );
  await p.keyboard.press("Escape");
  console.log(
    "PASS mixed portions, edit + merge, 160.000đ QR, completion, review and reorder",
  );
  await saveMenus(owner, {
    date: serviceDate(),
    productId: product,
    meals: [{ mealId: "dinner", stock: 5, salePrice: null, enabled: true }],
  });
  await saveChefSchedule(owner, {
    date: serviceDate(),
    mealId: "dinner",
    state: "published",
    preorderEnabled: true,
  });
  await navigate(p, "/dishes/" + product);
  await p.locator(".dish-order-actions button").last().click();
  await dialog.getByRole("radio").first().check();
  await tick("Bò thêm");
  await confirm();
  await navigate(p, "/cart");
  const dinner = await checkout(96000, false);
  const [service] = await rows<any>(
    "SELECT service_date,starts_at FROM order_delivery WHERE order_id=?",
    [dinner],
  );
  assert.equal(service.service_date, serviceDate());
  await navigate(p, "/dishes/" + product);
  await p.locator(".dish-order-actions button").last().click();
  await dialog.getByRole("radio").first().check();
  await tick("Bò thêm");
  // A delayed refresh of today's choices must not overwrite tomorrow's sold-out status.
  let release!: () => void;
  const delayed = new Promise<void>((resolve) => {
    release = resolve;
  });
  const refresh = p.waitForRequest((r: any) => r.url().endsWith("/toppings"));
  await p.route(
    "**/api/menus/*/toppings",
    async (r: any) => {
      const response = await r.fetch();
      await delayed;
      await r.fulfill({ response });
    },
    { times: 1 },
  );
  await p.evaluate(() => window.dispatchEvent(new Event("focus")));
  await refresh;
  await dialog.getByRole("button", { name: /Ngày mai/ }).click();
  await dialog.getByRole("radio").first().check();
  await dialog.getByText(/Bỏ topping đã hết/).waitFor();
  release();
  await p.waitForTimeout(150);
  assert.ok(await dialog.getByText(/Bỏ topping đã hết/).isVisible());
  assert.ok(await dialog.locator(".menu-choice-submit").isDisabled());
  await navigate(k, "/chef?tab=menu&day=tomorrow");
  await btn(k, "Topping · 2/3 đang bán").click();
  await changeStock();
  await p.evaluate(() => window.dispatchEvent(new Event("focus")));
  await dialog.getByRole("checkbox", { name: /Bò thêm.*15.000/ }).waitFor();
  await confirm();
  await navigate(p, "/cart");
  const beforeOpening = await p.evaluate(() =>
    localStorage.getItem("tgbd-cart"),
  );
  const pre = await checkout(96000, false);
  assert.ok(offsetFile);
  offset = parseUTC(service.starts_at).getTime() + 2000 - realDate.now();
  await writeFile(offsetFile, String(offset));
  await new Promise((r) => setTimeout(r, 400));
  await p.clock.setSystemTime(new Date());
  await k.clock.setSystemTime(new Date());
  await complete(dinner);
  console.log("PASS same-day dinner preorder completed at selected time");
  offset = parseUTC(slot.startsAt).getTime() + 2000 - realDate.now();
  await writeFile(offsetFile, String(offset));
  await new Promise((r) => setTimeout(r, 400));
  await p.clock.setSystemTime(new Date());
  await k.clock.setSystemTime(new Date());
  await complete(pre);
  await p.evaluate(
    (saved: string) => localStorage.setItem("tgbd-cart", saved),
    beforeOpening,
  );
  await navigate(p, "/cart");
  await p.locator(".user-bottom-action a").click();
  const opened = btn(p, "Xác nhận lịch giao hôm nay");
  await opened.waitFor();
  const latest = quoteResponse(p);
  await opened.click();
  const fresh = await (await latest).json();
  assert.equal(fresh.items[0].toppings[0].name, "Bò thêm");
  assert.equal(fresh.total, 96000);
  console.log(
    "PASS preserved selections and requoted cart across midnight and opening",
  );
  console.log("PASS 96.000đ preorder completed after rollover");
  assert.deepEqual(errors, []);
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
    await exec(
      "DELETE t FROM order_item_toppings t JOIN order_items i ON i.id=t.order_item_id WHERE i.order_id=?",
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
  await exec(
    "DELETE x FROM menu_topping_unavailable x JOIN product_toppings t ON t.id=x.topping_id WHERE t.product_id=?",
    [product],
  );
  await exec("DELETE FROM product_toppings WHERE product_id=?", [product]);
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
