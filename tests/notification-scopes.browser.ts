import assert from "node:assert/strict";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { createRequire } from "node:module";
import { mkdir } from "node:fs/promises";
import { rows, exec, pool, sqlDate, transaction } from "../src/lib/db";
import { notify } from "../src/lib/notifications";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.TEST_BASE_URL || "http://127.0.0.1:3210";
const dbURL = new URL(process.env.DATABASE_URL!);
assert.equal(dbURL.hostname, "127.0.0.1");
assert.equal(dbURL.port, process.env.TEST_MYSQL_PORT || "3307");
assert.equal(new URL(base).hostname, "127.0.0.1");
const serverTime = Date.parse(
  (await (await fetch(base + "/api/clock")).json()).serverNow,
);
const NativeDate = Date,
  offset = serverTime - NativeDate.now();
globalThis.Date = class extends NativeDate {
  constructor(...args: any[]) {
    if (args.length) super(args[0]);
    else super(NativeDate.now() + offset);
  }
  static now() {
    return NativeDate.now() + offset;
  }
} as DateConstructor;
const a = randomUUID(),
  other = randomUUID(),
  buyer = randomUUID(),
  chefA = randomUUID(),
  chefB = randomUUID(),
  sold = randomUUID(),
  bought = randomUUID(),
  product = randomUUID(),
  exception = randomUUID();
const ids = [a, other, buyer],
  orders = [sold, bought],
  errors: string[] = [],
  network: string[] = [],
  events: string[] = [];
const now = sqlDate();
let browser: any;
const output = process.env.TEST_OUTPUT || ".local/notification-qa";
await mkdir(output, { recursive: true });
async function emit(
  title: string,
  category = "order",
  orderId: string = sold,
  options: any = {},
) {
  return transaction((db) =>
    notify(
      db,
      a,
      category,
      title,
      title + " chi tiết",
      options.href || (orderId ? "/orders/" + orderId : "/notifications"),
      options,
    ),
  );
}
async function makeOrder(id: string, userId: string, chefId: string) {
  await exec("INSERT INTO orders SET ?", [
    {
      id,
      code: id.slice(0, 10).toUpperCase(),
      user_id: userId,
      chef_id: chefId,
      meal_id: "lunch",
      status: "ACCEPTED",
      payment_status: "PAID_AUTO",
      subtotal: 50000,
      delivery_fee: 0,
      total: 50000,
      recipient: "Khách QA",
      phone: "0900000000",
      address: "Địa chỉ nhận",
      lat: 10,
      lng: 106,
      chef_lat: 10,
      chef_lng: 106,
      distance_km: 0,
      bank_bin: "970436",
      bank_name: "VCB",
      account_no: "123",
      account_name: "QA",
      transfer_content: "TGBD" + id.slice(0, 10),
      idempotency_key: randomUUID(),
      expires_at: sqlDate(new Date(Date.now() + 3600000)),
      payment_confirmed_at: now,
      created_at: now,
      updated_at: now,
    },
  ]);
  await exec("INSERT INTO order_items VALUES (?,?,?,?,?,?,?,?)", [
    randomUUID(),
    id,
    "fixture",
    product,
    "Món QA",
    "/icon.svg",
    50000,
    2,
  ]);
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function navigate(page: any, path: string) {
  await page.goto(base + path);
  await page.locator('.bottom-nav:not([aria-hidden="true"])').waitFor();
  await page.waitForFunction(
    () => !document.querySelector(".nav-transition-exit"),
  );
  await sleep(150);
}
async function context(userId: string) {
  const token = randomBytes(32).toString("base64url"),
    digest = createHash("sha256").update(token).digest("hex");
  await exec("INSERT INTO sessions VALUES (?,?,?)", [
    digest,
    userId,
    sqlDate(new Date(Date.now() + 86400000)),
  ]);
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    locale: "vi-VN",
    timezoneId: "Asia/Ho_Chi_Minh",
    reducedMotion: "reduce",
  });
  await ctx.addCookies([
    {
      name: "tgbd_session",
      value: token,
      url: base,
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  await page.clock.setSystemTime(new Date());
  page.on("pageerror", (e: Error) => errors.push(e.message));
  page.on("response", (r: any) => {
    if (r.url().includes("/api/") && r.status() >= 500)
      network.push(r.status() + " " + r.url());
  });
  page.on("websocket", (ws: any) =>
    ws.on("framereceived", (f: any) => {
      try {
        events.push(JSON.parse(String(f.payload)).type);
      } catch {}
    }),
  );
  return { ctx, page };
}
try {
  for (const [id, role, label] of [
    [a, "chef", "Bếp và khách QA"],
    [other, "chef", "Bếp khác QA"],
    [buyer, "user", "Khách QA"],
  ])
    await exec(
      "INSERT INTO users (id,name,email,password_hash,role,created_at) VALUES (?,?,?,?,?,?)",
      [id, label, id + "@fixture.test", "fixture", role, now],
    );
  for (const [id, userId] of [
    [chefA, a],
    [chefB, other],
  ])
    await exec(
      "INSERT INTO chefs (id,user_id,name,bio,address,area,lat,lng,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
      [
        id,
        userId,
        "Bếp QA",
        "",
        "Địa chỉ bếp",
        "Khu vực",
        10,
        106,
        "approved",
        now,
      ],
    );
  await exec(
    "INSERT INTO products (id,chef_id,name,description,price,image_url,created_at) VALUES (?,?,?,?,?,?,?)",
    [product, chefA, "Món QA", "Món kiểm thử", 50000, "/icon.svg", now],
  );
  await makeOrder(sold, buyer, chefA);
  await makeOrder(bought, a, chefB);
  await exec("INSERT INTO payment_exceptions VALUES (?,?,?,?,?,?,?,?)", [
    exception,
    sold,
    buyer,
    "REFUND",
    50000,
    "Yêu cầu QA",
    "OPEN",
    now,
  ]);
  await exec(
    "INSERT INTO payment_request_details (exception_id,order_id,contact_phone) VALUES (?,?,?)",
    [exception, sold, "0900000000"],
  );
  const buyerNotice = await emit("Đơn mua cá nhân", "order", bought, {
    eventType: "ORDER_PAID",
  });
  const chefNotice = await emit("Đơn bán của bếp", "order", sold, {
    eventType: "ORDER_PAID",
  });
  const refund = await emit("Hoàn tiền cần xử lý", "order", sold, {
    eventType: "REFUND_REQUEST",
  });
  const shared = await emit("Tin chung hệ thống", "news", "", {
    scope: "shared",
    eventType: "ANNOUNCEMENT",
  });
  for (let i = 0; i < 105; i++) {
    const id = await emit(
      "Ưu đãi QA " + String(i).padStart(3, "0"),
      "promotion",
      "",
      { scope: "customer", href: "/offers" },
    );
    await exec("UPDATE notifications SET is_read=TRUE WHERE id=?", [id]);
  }
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const { page: p } = await context(a),
    { page: p2 } = await context(a);
  await navigate(p, "/notifications?tab=order");
  assert.equal(
    await p.getByRole("heading", { name: "Thông báo", exact: true }).count(),
    1,
  );
  assert.equal(
    await p
      .locator(".inbox-list")
      .getByText("Đơn mua cá nhân", { exact: true })
      .count(),
    1,
  );
  assert.equal(
    await p
      .locator(".inbox-list")
      .getByText("Đơn bán của bếp", { exact: true })
      .count(),
    0,
  );
  assert.equal(
    await p
      .locator('.bottom-nav a[href="/notifications"]')
      .getAttribute("aria-current"),
    "page",
  );
  await p.screenshot({
    path: output + "/customer-inbox-mobile.png",
    fullPage: true,
  });
  await p.getByRole("link").filter({ hasText: "Đơn mua cá nhân" }).click();
  await p.waitForURL("**/orders/" + bought);
  assert.equal(
    await p.locator('.bottom-nav a[href="/orders"]').count(),
    1,
    "Chef purchase retains customer navigation",
  );
  await p.goBack();
  await p.locator(".inbox-list").waitFor();
  assert.equal(new URL(p.url()).searchParams.get("tab"), "order");
  await p
    .getByRole("button", { name: /Đơn hàng/ })
    .getAttribute("aria-pressed")
    .then((v: string) => assert.equal(v, "true"));
  assert.equal(
    (
      await rows<any>("SELECT is_read FROM notifications WHERE id=?", [
        buyerNotice,
      ])
    )[0].is_read,
    1,
  );
  await navigate(p, "/chef/notifications?tab=order");
  assert.equal(
    await p
      .getByRole("heading", { name: "Thông báo bếp", exact: true })
      .count(),
    1,
  );
  assert.equal(
    await p
      .locator(".inbox-list")
      .getByText("Đơn bán của bếp", { exact: true })
      .count(),
    1,
  );
  assert.equal(
    await p
      .locator(".inbox-list")
      .getByText("Đơn mua cá nhân", { exact: true })
      .count(),
    0,
  );
  assert.equal(await p.locator(".chef-alert").count(), 1);
  await p.screenshot({
    path: output + "/chef-inbox-mobile.png",
    fullPage: true,
  });
  await p.getByRole("link").filter({ hasText: "Đơn bán của bếp" }).click();
  await p.waitForURL(
    (url: URL) =>
      url.pathname === "/chef" && url.searchParams.get("order") === sold,
  );
  assert.equal(
    await p
      .locator('.bottom-nav a[href="/chef?tab=orders"]')
      .getAttribute("aria-current"),
    "page",
  );
  await p.goBack();
  await p.locator(".inbox-list").waitFor();
  assert.equal(new URL(p.url()).pathname, "/chef/notifications");
  assert.equal(new URL(p.url()).searchParams.get("tab"), "order");
  console.log("PASS role routes, separate lists, badge tabs and Back");
  await navigate(p, "/notifications?tab=order");
  await navigate(p2, "/chef/notifications?tab=order");
  await sleep(1800);
  const before = (
    await p.locator('.bottom-nav a[href="/notifications"] .badge').innerText()
  ).trim();
  const live = await emit("Đơn realtime của bếp", "order", sold, {
    eventType: "ORDER_PAID",
  });
  await p
    .getByRole("status")
    .filter({ hasText: "Bếp của bạn · Đơn realtime của bếp" })
    .waitFor();
  await p2
    .locator(".inbox-list")
    .getByText("Đơn realtime của bếp", { exact: true })
    .waitFor();
  assert.equal(
    (
      await p.locator('.bottom-nav a[href="/notifications"] .badge').innerText()
    ).trim(),
    before,
  );
  await p
    .getByRole("status")
    .filter({ hasText: "Đơn realtime của bếp" })
    .getByRole("button", { name: "Xem", exact: true })
    .click();
  await p.waitForURL(
    (url: URL) =>
      url.pathname === "/chef" && url.searchParams.get("order") === sold,
  );
  await p2
    .locator(".inbox-entry")
    .filter({ hasText: "Đơn realtime của bếp" })
    .waitFor({ state: "visible" });
  await p2.waitForFunction(
    (title: string) =>
      Array.from(document.querySelectorAll(".inbox-entry")).some(
        (n) =>
          n.textContent?.includes(title) && !n.classList.contains("unread"),
      ),
    "Đơn realtime của bếp",
  );
  console.log(
    "PASS live WebSocket toast, independent badge and read synchronization across devices",
  );
  await navigate(p, "/chef/notifications?tab=reconciliation");
  await p.getByRole("button", { name: "Đọc tất cả", exact: true }).click();
  await p.waitForFunction(() => !document.querySelector(".inbox-entry.unread"));
  assert.equal(
    await p.locator(".chef-alert").count(),
    1,
    "Reading does not resolve refund work",
  );
  assert.equal(
    (
      await rows<any>("SELECT status FROM payment_exceptions WHERE id=?", [
        exception,
      ])
    )[0].status,
    "OPEN",
  );
  await navigate(p, "/chef/notifications?tab=system");
  await p.getByRole("button", { name: "Đọc tất cả", exact: true }).click();
  await p.waitForFunction(() => !document.querySelector(".inbox-entry.unread"));
  await navigate(p, "/notifications?tab=news");
  assert.equal(
    await p.locator(".inbox-entry.unread").count(),
    0,
    "Shared news read in both inboxes",
  );
  await navigate(p, "/notifications?tab=promotion");
  await p.locator(".inbox-entry").first().waitFor();
  for (
    let i = 0;
    i < 12 && (await p.locator(".inbox-entry").count()) < 105;
    i++
  ) {
    await p.evaluate(() =>
      window.scrollTo(0, document.documentElement.scrollHeight),
    );
    await sleep(500);
    const more = p.getByRole("button", { name: "Xem thêm", exact: true });
    if (await more.isVisible().catch(() => false)) await more.click();
  }
  assert.equal(await p.locator(".inbox-entry").count(), 105);
  assert.equal(
    new Set(
      await p
        .locator(".inbox-entry")
        .evaluateAll((all: any[]) =>
          all.map((n) => n.getAttribute("href") + "|" + n.textContent),
        ),
    ).size,
    105,
  );
  await p.locator(".inbox-entry").last().scrollIntoViewIfNeeded();
  await sleep(200);
  const scrolled = await p.evaluate(() => window.scrollY);
  await p.locator(".inbox-entry").last().click();
  await p.waitForURL("**/offers");
  await p.goBack();
  await sleep(600);
  await p.waitForFunction(
    (y: number) => Math.abs(window.scrollY - y) < 150,
    scrolled,
  );
  assert.equal(new URL(p.url()).searchParams.get("tab"), "promotion");
  assert.equal(await p.locator(".inbox-entry").count(), 105);
  await p.screenshot({
    path: output + "/history-inbox-mobile.png",
    fullPage: false,
  });
  const oldNotice = (
    await rows<any>(
      "SELECT id FROM notifications WHERE user_id=? AND title='Ưu đãi QA 000'",
      [a],
    )
  )[0].id;
  await exec("UPDATE notifications SET is_read=FALSE WHERE id=?", [oldNotice]);
  await navigate(p, "/notifications?open=" + oldNotice + "&tab=promotion");
  await p.waitForFunction(
    () => !new URL(location.href).searchParams.has("open"),
  );
  assert.equal(
    (
      await rows<any>("SELECT is_read FROM notifications WHERE id=?", [
        oldNotice,
      ])
    )[0].is_read,
    1,
    "Older push is marked read",
  );
  console.log(
    "PASS 105 notifications, automatic pagination, shared read state and old push opening",
  );
  for (const width of [320, 390, 768, 1280]) {
    await p.setViewportSize({ width, height: 844 });
    for (const path of [
      "/notifications?tab=order",
      "/chef/notifications?tab=reconciliation",
    ]) {
      await navigate(p, path);
      assert.equal(
        await p.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        false,
        "No overflow at " + width + " " + path,
      );
    }
  }
  const { page: guest } = await context(buyer);
  await navigate(guest, "/chef/notifications");
  assert.equal(
    await guest
      .getByText("Bếp chưa được duyệt hoặc đang tạm ngưng.", { exact: false })
      .count(),
    1,
  );
  const denied = await guest.evaluate(async () => {
    const r = await fetch("/api/notifications?scope=chef");
    return r.status;
  });
  assert.equal(denied, 403);
  assert.equal(errors.length, 0, errors.join("\n"));
  assert.equal(network.length, 0, network.join("\n"));
  assert.ok(
    events.includes("notification") && events.includes("notification-read"),
  );
  console.log(
    "PASS mobile/tablet/desktop widths, access restrictions and no page errors",
  );
  console.log("PASS notification UI browser regression");
} finally {
  await browser?.close();
  await exec(
    "DELETE c FROM notification_context c JOIN notifications n ON n.id=c.notification_id WHERE n.user_id IN (?)",
    [ids],
  );
  await exec("DELETE FROM notifications WHERE user_id IN (?)", [ids]);
  await exec(
    "DELETE r FROM outbox_receipts r JOIN realtime_outbox e ON e.id=r.event_id WHERE e.user_id IN (?)",
    [ids],
  );
  await exec("DELETE FROM realtime_outbox WHERE user_id IN (?)", [ids]);
  await exec("DELETE FROM payment_request_details WHERE exception_id=?", [
    exception,
  ]);
  await exec("DELETE FROM payment_exceptions WHERE id=?", [exception]);
  for (const table of [
    "order_delivery",
    "sepay_order_settings",
    "order_items",
    "order_events",
  ])
    await exec("DELETE FROM " + table + " WHERE order_id IN (?)", [orders]);
  await exec("DELETE FROM orders WHERE id IN (?)", [orders]);
  await exec("DELETE FROM products WHERE id=?", [product]);
  await exec("DELETE FROM chefs WHERE id IN (?)", [[chefA, chefB]]);
  await exec("DELETE FROM sessions WHERE user_id IN (?)", [ids]);
  await exec("DELETE FROM users WHERE id IN (?)", [ids]);
  await pool().end();
  globalThis.Date = NativeDate;
}
