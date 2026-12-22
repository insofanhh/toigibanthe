const assert = require("node:assert/strict");
const { mkdir } = require("node:fs/promises");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.TEST_BASE_URL || "http://127.0.0.1:3000";
assert.ok(["127.0.0.1", "localhost"].includes(new URL(base).hostname));
const location = {
  address: "20 Võ Văn Tần, Quận 3, TP.HCM",
  lat: 10.7817,
  lng: 106.6809,
};
const today = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Ho_Chi_Minh",
}).format(new Date());
const dish = {
  id: "guest-dish",
  menuId: "guest-menu",
  chefId: "guest-chef",
  chefName: "Bếp kiểm thử",
  chefAvatar: "/icon.svg",
  name: "Món kiểm thử",
  description: "Món kiểm thử",
  ingredients: "",
  image: "/icon.svg",
  price: 69000,
  originalPrice: 69000,
  stock: 10,
  meal: "late",
  mode: "REGULAR",
  serviceDate: today,
  cutoffAt: new Date(Date.now() + 7200000).toISOString(),
  slots: [],
  rating: 4.8,
  ratingCount: 2,
  prepMinutes: 25,
  distance: 1,
  liked: false,
};
const user = {
  id: "guest-buyer",
  name: "Người mua",
  email: "guest@example.invalid",
  phone: "0901234567",
  role: "user",
  active: 1,
};
const zero = {
  total: 0,
  order: 0,
  news: 0,
  promotion: 0,
  reconciliation: 0,
  system: 0,
};
(async () => {
  await mkdir(".local/guest-checkout-check", { recursive: true });
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
    headless: true,
  });
  try {
    for (const width of [390, 320, 1280]) {
      const context = await browser.newContext({
        viewport: { width, height: 844 },
        isMobile: width < 600,
        hasTouch: width < 600,
        reducedMotion: "reduce",
        timezoneId: "Asia/Ho_Chi_Minh",
      });
      const topping = {
        id: "fc736a5e-8733-4c8d-aa84-6a21361eefba",
        name: "Trứng",
        price: 5000,
        available: true,
      };
      const custom = width === 390;
      const unit = dish.price + (custom ? topping.price : 0);
      const page = await context.newPage();
      page.setDefaultTimeout(12000);
      const errors = [];
      let authenticated = false,
        quoteRequests = 0,
        orderCreates = 0,
        checkout;
      page.on("pageerror", (e) => errors.push(e.message));
      await context.addInitScript((loc) => {
        if (!localStorage.getItem("tgbd-location"))
          localStorage.setItem("tgbd-location", JSON.stringify(loc));
      }, location);
      await context.route("**/api/**", async (route) => {
        const req = route.request(),
          url = new URL(req.url()),
          path = url.pathname;
        let data = {},
          status = 200;
        if (path === "/api/auth/me")
          data = { user: authenticated ? user : null, chef: null };
        else if (path === "/api/clock")
          data = { serverNow: new Date().toISOString() };
        else if (path === "/api/cart/availability")
          data = { unavailableMenuIds: [] };
        else if (path === "/api/auth/google/config")
          data = { configured: true };
        else if (path === "/api/auth/login") {
          if (req.postDataJSON().password !== "Correct-test-password1") {
            status = 401;
            data = { error: "Email hoặc mật khẩu chưa đúng." };
          } else {
            authenticated = true;
            data = { user };
          }
        } else if (path === "/api/auth/register")
          data = {
            verificationRequired: true,
            email: user.email,
            mailSent: true,
          };
        else if (path === "/api/auth/password-reset/request")
          data = { ok: true };
        else if (path === "/api/menus/guest-menu/toppings")
          data = { stock: 10, toppings: [topping] };
        else if (path === "/api/catalog")
          data = {
            dishes: [{ ...dish, hasToppings: custom }],
            chefs: [],
            meals: [],
            campaign: null,
            banners: [],
            hasMore: false,
            cursor: null,
            serverNow: new Date().toISOString(),
            serviceDate: today,
          };
        else if (path === "/api/home-popups")
          data = {
            settings: {
              version: "test",
              frequency: "session",
              priority: "install",
              delaySeconds: 0,
              install: { enabled: false },
              promotion: { enabled: false },
            },
            serverNow: new Date().toISOString(),
          };
        else if (path === "/api/notifications/counts")
          data = { scopedCounts: { customer: zero, chef: zero, admin: zero } };
        else if (path === "/api/addresses") data = { addresses: [] };
        else if (path === "/api/vouchers") data = { vouchers: [] };
        else if (path === "/api/orders/attempt") data = { id: null };
        else if (path === "/api/realtime/ticket") {
          status = 503;
          data = { error: "Realtime disabled in this browser fixture." };
        } else if (path === "/api/orders/quote") {
          quoteRequests++;
          if (!authenticated) {
            status = 401;
            data = { error: "Vui lòng đăng nhập." };
          } else
            data = {
              items: req
                .postDataJSON()
                .items.map((item) => ({
                  ...item,
                  toppings: custom ? [topping] : [],
                  price: unit,
                })),
              subtotal: unit,
              discount: 0,
              deliveryFee: 15000,
              total: unit + 15000,
            };
        } else if (path === "/api/orders" && req.method() === "POST") {
          orderCreates++;
          status = 500;
          data = {
            error: "Order creation is intentionally blocked by this test.",
          };
        }
        await route.fulfill({
          status,
          contentType: "application/json",
          body: JSON.stringify(data),
        });
      });
      await page.goto(base + "/");
      await page.locator(".dish-card .add-button").first().click();
      if (custom) {
        await page.getByRole("checkbox", { name: /Trứng/ }).check();
        await page.locator(".menu-choice-submit").click();
      }
      await page.locator(".cart-dock").waitFor();
      const saved = await page.evaluate(() =>
        JSON.parse(localStorage.getItem("tgbd-cart")),
      );
      assert.equal(saved.length, 1);
      if (custom) assert.equal(saved[0].toppings[0].id, topping.id);
      assert.equal(saved[0].quantity, 1);
      assert.equal(saved[0].dish.menuId, dish.menuId);
      await page.locator(".cart-dock").click();
      await page.getByRole("link", { name: /Tiếp tục/ }).click();
      await page
        .getByRole("heading", { name: "Đăng nhập để tiếp tục" })
        .waitFor();
      checkout = new URL(page.url()).pathname + new URL(page.url()).search;
      assert.equal(
        new URL(page.url()).searchParams.get("group"),
        saved[0].groupId,
      );
      assert.equal(quoteRequests, 0, "Guest must not request payment quote");
      assert.equal(orderCreates, 0, "Guest must not create an order");
      await page.getByRole("link", { name: "Đăng nhập", exact: true }).click();
      await page.waitForURL((url) => url.pathname === "/login");
      await page.locator("input[name=password]").waitFor();

      if (await page.locator(".cart-dock").count()) {
        await page.screenshot({
          path: ".local/guest-checkout-check/reproduced-" + width + ".png",
          fullPage: true,
        });
        console.log("REPRODUCED cart dock overlays login form with guest cart");
      }
      assert.equal(
        await page.locator(".cart-dock").count(),
        0,
        "Cart dock must not cover the authentication form",
      );
      assert.equal(new URL(page.url()).searchParams.get("next"), checkout);
      assert.equal(await page.locator(".bottom-nav").count(), 0);
      const login = page.url();
      await page
        .getByRole("button", {
          name: "Chưa có tài khoản? Đăng ký",
          exact: true,
        })
        .click();
      await page.getByRole("heading", { name: "Tạo tài khoản" }).waitFor();
      assert.equal(await page.locator(".cart-dock").count(), 0);
      await page.locator("[name=name]").fill("Người mua");
      await page.locator("[name=email]").fill(user.email);
      await page.locator("[name=password]").fill("Correct-test-password1");
      await page
        .getByRole("button", { name: "Tạo tài khoản", exact: true })
        .click();
      await page
        .getByRole("heading", { name: "Xác minh email", exact: true })
        .waitFor();
      assert.equal(await page.locator(".cart-dock").count(), 0);
      await page
        .getByRole("button", { name: "Trở về đăng nhập", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Quên mật khẩu?", exact: true })
        .click();
      await page
        .getByRole("heading", { name: "Quên mật khẩu?", exact: true })
        .waitFor();
      assert.equal(await page.locator(".cart-dock").count(), 0);
      await page.locator("[name=email]").fill(user.email);
      await page
        .getByRole("button", { name: "Gửi liên kết", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Trở về đăng nhập", exact: true })
        .click();
      await page.goto(base + "/reset-password?token=browser-test");
      await page
        .getByRole("heading", { name: "Đặt lại mật khẩu", exact: true })
        .waitFor();
      assert.equal(await page.locator(".cart-dock").count(), 0);
      await page.goto(login);
      await page.locator("[name=email]").fill(user.email);
      await page.locator("[name=password]").fill("wrong-password");
      await page
        .getByRole("button", { name: "Đăng nhập", exact: true })
        .click();
      await page
        .getByText("Email hoặc mật khẩu chưa đúng.", { exact: true })
        .waitFor();
      assert.equal(await page.locator(".cart-dock").count(), 0);
      assert.equal(new URL(page.url()).searchParams.get("next"), checkout);
      await page.reload();
      await page.locator("[name=email]").fill(user.email);
      await page.locator("[name=password]").fill("Correct-test-password1");
      await page.screenshot({
        path: ".local/guest-checkout-check/login-fixed-" + width + ".png",
        fullPage: true,
      });
      const quoteReady = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/api/orders/quote" &&
          response.status() === 200,
      );
      await page
        .getByRole("button", { name: "Đăng nhập", exact: true })
        .click();
      await page.waitForURL(base + checkout);
      const quoted = await quoteReady;
      if (custom)
        assert.deepEqual(quoted.request().postDataJSON().items[0].toppingIds, [
          topping.id,
        ]);
      await page.getByRole("button", { name: /Tạo đơn ·/ }).waitFor();
      assert.equal(await page.locator(".cart-dock").count(), 0);
      assert.ok(quoteRequests > 0);
      assert.equal(
        orderCreates,
        0,
        "Test stops before placing an actual order",
      );
      assert.deepEqual(
        await page.evaluate(() =>
          JSON.parse(localStorage.getItem("tgbd-cart")),
        ),
        saved,
        "Cart survives all authentication screens and refresh",
      );
      await page.goto(base + "/");
      await page.locator(".cart-dock").waitFor();
      assert.equal(
        await page.locator(".cart-dock .cart-count").innerText(),
        "1",
      );
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        false,
      );
      assert.deepEqual(errors, []);
      console.log(
        "PASS guest checkout, registration, verification, password reset, failed login, refresh and exact checkout return at " +
          width +
          "px",
      );
      await context.close();
    }
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
