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
const output = process.env.TEST_OUTPUT || ".local/product-deletion-check";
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
  const y = randomUUID(),
    my = randomUUID();
  const z = randomUUID();
  const image = "https://images.unsplash.com/photo-1511690743698-d9d85f2fbf38";
  await exec("UPDATE products SET image_url=? WHERE id=?", [image, product]);
  for (const [id, title, price] of [
    [y, "Salad QA", 15000],
    [z, "Món chưa bán QA", 30000],
  ] as const)
    await exec(
      "INSERT INTO products (id,chef_id,name,description,price,image_url,created_at) VALUES (?,?,?,?,?,?,?)",
      [id, chefId, title, "Món kiểm thử", price, image, sqlDate()],
    );
  await exec(
    "INSERT INTO daily_menu (id,session_id,product_id,meal_id,cutoff_at,stock) VALUES (?,?,?,?,?,?)",
    [
      my,
      session,
      y,
      "lunch",
      dish.cutoffAt.replace("T", " ").replace("Z", ""),
      20,
    ],
  );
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
  const yd = {
    ...dish,
    id: y,
    menuId: my,
    name: "Salad QA",
    price: 15000,
    originalPrice: 15000,
  };
  async function api(page: any, path: string, method = "GET", body?: any) {
    return page.evaluate(
      async ({ path, method, body }: any) => {
        const response = await fetch("/api/" + path, {
          method,
          headers: { "content-type": "application/json" },
          ...(body ? { body: JSON.stringify(body) } : {}),
        });
        return { status: response.status, json: await response.json() };
      },
      { path, method, body },
    );
  }
  await navigate(p, "/cart");
  await p.evaluate(
    (value: any) => localStorage.setItem("tgbd-cart", JSON.stringify(value)),
    [
      { dish, quantity: 1, groupId: group },
      { dish: yd, quantity: 1, groupId: group },
      { dish: preDish, quantity: 1, groupId: preGroup },
    ],
  );
  await navigate(p, "/checkout?group=" + group);
  await p.locator(".user-bottom-action button:not([disabled])").waitFor();
  assert.equal(
    (
      await api(p, "orders/quote", "POST", {
        items: [
          { menuId: menu, quantity: 1 },
          { menuId: my, quantity: 1 },
        ],
        lat: location.lat,
        lng: location.lng,
      })
    ).json.total,
    96000,
  );
  const oldOrder = await api(p, "orders", "POST", {
    items: [
      { menuId: menu, quantity: 1 },
      { menuId: my, quantity: 1 },
    ],
    ...location,
    phone: buyer.phone,
    recipient: buyer.name,
    expectedTotal: 96000,
    expectedDeliveryFee: 12000,
    idempotencyKey: randomUUID(),
  });
  assert.equal(oldOrder.status, 200);
  const oldOrderId = oldOrder.json.id;
  await api(p, "favorites", "POST", { productId: product, liked: true });
  let quoteStarted = () => {};
  const quoteWaiting = new Promise<void>((resolve) => {
    quoteStarted = resolve;
  });
  const heldQuote = new Promise<void>((resolve) => {
    unblockQuote = resolve;
  });
  await p.route(
    "**/api/orders/quote",
    async (route: any) => {
      const response = await route.fetch();
      quoteStarted();
      await heldQuote;
      await route.fulfill({ response });
    },
    { times: 1 },
  );
  await p.evaluate(() => window.dispatchEvent(new Event("focus")));
  await Promise.race([
    quoteWaiting,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error("Quote fixture did not start")), 15000),
    ),
  ]);
  const guest = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const g = await guest.newPage();
  g.setDefaultTimeout(15000);
  await g.goto(base);
  await g.evaluate(
    ({ dish, location }: any) => {
      localStorage.setItem("tgbd-location", JSON.stringify(location));
      localStorage.setItem(
        "tgbd-cart",
        JSON.stringify([{ dish, quantity: 1, groupId: "guest" }]),
      );
    },
    { dish, location },
  );
  await navigate(g, "/cart");
  await g.getByRole("link", { name: "Tiếp tục", exact: false }).waitFor();
  assert.equal(
    (await api(g, "chef/products/" + product, "DELETE", {})).status,
    401,
  );
  assert.equal(
    (await api(p, "chef/products/" + product, "DELETE", {})).status,
    403,
  );
  await navigate(k, "/chef?tab=products");
  assert.equal(
    (await api(k, "chef/products/not-uuid", "DELETE", {})).status,
    400,
  );
  assert.equal((await api(k, "chef/products", "DELETE", {})).status, 404);
  assert.equal(
    (await api(k, "chef/products/" + product + "/extra", "DELETE", {})).status,
    404,
  );
  assert.equal(
    (await api(k, "chef/products/" + randomUUID(), "DELETE", {})).status,
    404,
  );
  assert.equal(
    (
      await api(g, "cart/availability", "POST", {
        menuIds: Array(101).fill(menu),
      })
    ).status,
    400,
  );
  const cross = await k
    .context()
    .request.delete(base + "/api/chef/products/" + product, {
      headers: { origin: "https://blocked.invalid" },
    });
  assert.equal(cross.status(), 403);
  await k.getByRole("button", { name: "Thêm món", exact: true }).click();
  assert.equal(
    await k.getByRole("button", { name: "Xóa món", exact: true }).count(),
    0,
  );
  await k.getByRole("button", { name: "Đóng", exact: true }).first().click();
  await k
    .getByRole("button", { name: "Chỉnh sửa " + dish.name, exact: true })
    .click();
  const outer = k.locator("dialog").first();
  await k
    .getByRole("textbox", { name: "Tên món", exact: true })
    .fill("Bản sửa chưa lưu");
  await k
    .getByRole("spinbutton", { name: "Giá gốc (đ)", exact: true })
    .fill("");
  await k.getByRole("button", { name: "Xóa món", exact: true }).click();
  assert.equal(await k.locator("dialog[open]").count(), 2);
  await k.getByRole("button", { name: "Giữ lại", exact: true }).click();
  assert.equal(
    await outer
      .getByRole("textbox", { name: "Tên món", exact: true })
      .inputValue(),
    "Bản sửa chưa lưu",
  );
  await k.getByRole("button", { name: "Xóa món", exact: true }).click();
  await k.keyboard.press("Escape");
  await k.getByRole("button", { name: "Xóa món", exact: true }).waitFor();
  await k.getByRole("button", { name: "Xóa món", exact: true }).click();
  await k.goBack();
  await outer.getByRole("textbox", { name: "Tên món", exact: true }).waitFor();
  assert.equal(
    await outer
      .getByRole("textbox", { name: "Tên món", exact: true })
      .inputValue(),
    "Bản sửa chưa lưu",
  );
  await k.getByRole("button", { name: "Xóa món", exact: true }).click();
  await k.mouse.click(5, 20);
  await outer.getByRole("textbox", { name: "Tên món", exact: true }).waitFor();
  await k.getByRole("button", { name: "Xóa món", exact: true }).click();
  assert.equal(
    await k
      .getByRole("button", { name: "Giữ lại", exact: true })
      .evaluate((el: any) => el === document.activeElement),
    true,
  );
  for (const width of [320, 390, 768]) {
    await k.setViewportSize({ width, height: 844 });
    assert.ok(
      await k.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    const size = await k
      .getByRole("button", { name: "Giữ lại", exact: true })
      .boundingBox();
    assert.ok(size.height >= 44);
  }
  await k.setViewportSize({ width: 390, height: 844 });
  await k.screenshot({ path: output + "/confirm.png", fullPage: true });
  // Abort the first request before it reaches the server. The form remains recoverable.
  await k.route(
    "**/api/chef/products/" + product,
    async (route: any) => route.abort("failed"),
    { times: 1 },
  );
  await k
    .locator(".product-delete-confirm")
    .getByRole("button", { name: "Xóa món", exact: true })
    .click();
  await k
    .locator(".product-delete-confirm")
    .getByText("Bạn có thể thử xóa lại", { exact: false })
    .waitFor();
  assert.equal(
    (await rows<any>("SELECT active FROM products WHERE id=?", [product]))[0]
      .active,
    1,
  );
  // The server commits, but the response is lost. Retrying must recover safely.
  await k.route(
    "**/api/chef/products/" + product,
    async (route: any) => {
      const result = await route.fetch();
      assert.equal(result.status(), 200);
      await route.abort("failed");
    },
    { times: 1 },
  );
  await k
    .locator(".product-delete-confirm")
    .getByRole("button", { name: "Xóa món", exact: true })
    .click();
  await k
    .locator(".product-delete-confirm")
    .getByText("Bạn có thể thử xóa lại", { exact: false })
    .waitFor();
  assert.equal(
    (await rows<any>("SELECT active FROM products WHERE id=?", [product]))[0]
      .active,
    0,
  );
  await k
    .locator(".product-delete-confirm")
    .getByRole("button", { name: "Xóa món", exact: true })
    .click();
  await k.getByText("Đã xóa " + dish.name, { exact: true }).waitFor();
  assert.equal(await k.locator("dialog[open]").count(), 0);
  assert.equal(await k.evaluate(() => document.body.style.position), "");
  await k
    .getByRole("button", { name: "Chỉnh sửa " + dish.name, exact: true })
    .waitFor({ state: "detached" });
  await p.evaluate(() => window.dispatchEvent(new Event("focus")));
  await p.getByText(dish.name + " đã ngừng bán", { exact: false }).waitFor();
  unblockQuote();
  await p.waitForTimeout(150);
  assert.equal(
    await p.locator(".user-bottom-action button").isDisabled(),
    true,
  );
  assert.equal(
    await p.getByRole("link", { name: "Sửa giỏ hàng", exact: true }).count(),
    1,
  );
  await g.route(
    "**/api/cart/availability",
    async (route: any) => route.abort("failed"),
    { times: 1 },
  );
  await g.evaluate(() => window.dispatchEvent(new Event("focus")));
  await g
    .getByText("Chưa kiểm tra được món trong giỏ.", { exact: false })
    .waitFor();
  assert.equal(
    await g.getByRole("button", { name: "Bỏ món", exact: true }).count(),
    0,
  );
  await g.getByRole("button", { name: "Thử lại", exact: true }).click();
  await g.getByRole("button", { name: "Bỏ món", exact: true }).waitFor();
  await g.screenshot({ path: output + "/guest-cart.png", fullPage: true });
  await g.getByRole("button", { name: "Bỏ món", exact: true }).click();
  await g
    .getByRole("heading", { name: "Giỏ hàng chưa có món", exact: true })
    .waitFor();
  await p.getByRole("link", { name: "Sửa giỏ hàng", exact: true }).click();
  await p
    .getByRole("button", { name: "Bỏ món", exact: true })
    .first()
    .waitFor();
  assert.equal(
    await p.getByRole("button", { name: "Bỏ món", exact: true }).count(),
    2,
  );
  await p.screenshot({ path: output + "/mixed-cart.png", fullPage: true });
  await p.getByRole("button", { name: "Bỏ món", exact: true }).first().click();
  await p.getByRole("link", { name: "Tiếp tục", exact: false }).waitFor();
  assert.equal(
    await p.getByRole("button", { name: "Bỏ món", exact: true }).count(),
    1,
  );
  await p.getByRole("link", { name: "Tiếp tục", exact: false }).click();
  await p.locator(".user-bottom-action button:not([disabled])").waitFor();
  assert.equal(
    (
      await api(p, "orders/quote", "POST", {
        items: [{ menuId: my, quantity: 1 }],
        lat: location.lat,
        lng: location.lng,
      })
    ).json.total,
    27000,
  );
  assert.equal(
    (await api(p, "favorites", "POST", { productId: product, liked: true }))
      .json.code,
    "PRODUCT_DELETED",
  );
  const favorites = await api(p, "favorites");
  assert.equal(
    favorites.json.favorites.some((f: any) => f.id === product),
    false,
  );
  assert.equal(
    (await api(p, "favorites", "POST", { productId: product, liked: false }))
      .status,
    200,
  );
  await pay(oldOrderId, 96000);
  await complete(oldOrderId);
  assert.equal(
    (
      await api(p, "orders/" + oldOrderId + "/review", "POST", {
        rating: 5,
        body: "Đã nhận món",
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await rows<any>("SELECT rating_count FROM products WHERE id=?", [product])
    )[0].rating_count,
    1,
  );
  const adminActor = {
    ...buyer,
    id: randomUUID(),
    email: randomUUID() + "@pricing.invalid",
    role: "admin",
  } as Actor;
  actors.push(adminActor);
  await exec(
    "INSERT INTO users (id,name,email,phone,password_hash,role,created_at) VALUES (?,?,?,?,?,?,?)",
    [
      adminActor.id,
      "Admin xóa món QA",
      adminActor.email,
      buyer.phone,
      "fixture",
      "admin",
      sqlDate(),
    ],
  );
  const a = await context(adminActor);
  await navigate(a, "/admin?tab=products&chef=" + chefId + "&pstatus=deleted");
  await a.locator('.product-status[data-state="deleted"]').first().waitFor();
  assert.equal(
    await a.getByRole("button", { name: "Cho hiển thị", exact: true }).count(),
    0,
  );
  assert.equal(
    (
      await api(a, "admin/products/" + product, "POST", {
        active: true,
        reason: "Bật lại từ tab cũ",
      })
    ).json.code,
    "PRODUCT_DELETED",
  );
  await a.screenshot({ path: output + "/admin-deleted.png", fullPage: true });
  // Deleting a never-published product and the final product empties the chef's warehouse.
  assert.equal((await api(k, "chef/products/" + z, "DELETE", {})).status, 200);
  const again = await api(k, "chef/products/" + product, "DELETE", {});
  assert.equal(again.status, 200);
  assert.equal(again.json.alreadyDeleted, true);
  assert.equal((await api(k, "chef/products/" + y, "DELETE", {})).status, 200);
  await navigate(k, "/chef?tab=products");
  await k
    .getByRole("heading", { name: "Kho món trống", exact: true })
    .waitFor();
  await navigate(p, "/dishes/" + product);
  await p
    .getByText("Món đã ngừng bán hoặc chưa nhận đặt", { exact: true })
    .waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS product deletion browser: auth/origin/validation, two-stage mobile confirmation, dirty form/back/Escape/focus, recoverable request failure, actual deletion, scroll unlock, guest/mixed cart, stale checkout, repricing, old links and empty warehouse.",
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
  await exec(
    "DELETE d FROM product_deletions d JOIN products p ON p.id=d.product_id WHERE p.chef_id=?",
    [chefId],
  );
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
