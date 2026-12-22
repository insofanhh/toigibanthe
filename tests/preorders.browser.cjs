const assert = require("node:assert/strict");
const { mkdir } = require("node:fs/promises");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.TEST_BASE_URL || "http://127.0.0.1:3000";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(base).hostname));
const today = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Ho_Chi_Minh",
}).format(new Date());
const tomorrow = new Date(today + "T12:00:00+07:00");
tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
const date = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Ho_Chi_Minh",
}).format(tomorrow);
const at = (time) => new Date(date + "T" + time + ":00+07:00").toISOString();
const slots = [
  {
    id: "slot-lunch",
    startsAt: at("11:00"),
    endsAt: at("12:00"),
    capacity: 0,
    remaining: 0,
    automatic: true,
    enabled: true,
  },
  {
    id: "slot-full",
    startsAt: at("11:30"),
    endsAt: at("12:00"),
    capacity: 1,
    remaining: 0,
    enabled: true,
  },
];
const options = [
  {
    menuId: "menu-breakfast",
    meal: "breakfast",
    price: 25000,
    originalPrice: 25000,
    stock: 10,
    cutoffAt: at("08:00"),
    serviceDate: date,
    scheduleId: "schedule-breakfast",
    opensAt: at("06:00"),
    cancelBefore: at("05:30"),
    mode: "PREORDER",
    slots: [
      {
        ...slots[0],
        id: "slot-breakfast",
        startsAt: at("07:00"),
        endsAt: at("07:30"),
      },
    ],
  },
  {
    menuId: "menu-lunch",
    meal: "lunch",
    price: 30000,
    originalPrice: 30000,
    stock: 8,
    cutoffAt: at("12:00"),
    serviceDate: date,
    scheduleId: "schedule-lunch",
    opensAt: at("09:00"),
    cancelBefore: at("08:30"),
    mode: "PREORDER",
    slots,
  },
];
const dish = {
  id: "dish-fixture",
  chefId: "chef-fixture",
  chefName: "Bếp Bình Anh",
  chefAvatar: "/icon.svg",
  name: "Cơm thịt kim chi",
  description: "Cơm nóng cùng thịt và kim chi",
  ingredients: "Thịt, kim chi, cơm",
  image: "/icon.svg",
  rating: 4.8,
  ratingCount: 12,
  distance: 1.2,
  prepMinutes: 25,
  liked: false,
  ...options[0],
  options,
};
const legacy = {
  ...options[0],
  menuId: "menu-today",
  scheduleId: undefined,
  opensAt: undefined,
  cancelBefore: undefined,
  meal: "late",
  serviceDate: today,
  mode: "REGULAR",
  cutoffAt: new Date(Date.now() + 3 * 3600000).toISOString(),
  slots: [],
  price: 27000,
};
dish.options = [legacy, ...options];
const waitingOption = {
  ...options[0],
  menuId: "menu-waiting",
  serviceDate: today,
  opensAt: new Date(Date.now() + 3600000).toISOString(),
  cutoffAt: new Date(Date.now() + 7200000).toISOString(),
  mode: "WAITING",
};
const waitingDish = {
  ...dish,
  ...waitingOption,
  id: "dish-waiting",
  name: "Món chưa mở bán",
  options: [waitingOption],
};
const newTomorrow = new Date(tomorrow);
newTomorrow.setUTCDate(newTomorrow.getUTCDate() + 1);
const newDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Ho_Chi_Minh",
}).format(newTomorrow);
const meals = [
  {
    id: "breakfast",
    name: "Bữa sáng",
    cutoff: "08:00",
    cutoffAt: at("08:00"),
    disabled: false,
  },
  {
    id: "lunch",
    name: "Bữa trưa",
    cutoff: "12:00",
    cutoffAt: at("12:00"),
    disabled: false,
  },
  {
    id: "dinner",
    name: "Bữa tối",
    cutoff: "19:00",
    cutoffAt: at("19:00"),
    disabled: false,
  },
  {
    id: "late",
    name: "Quẩy đêm",
    cutoff: "23:59",
    cutoffAt: at("23:59"),
    disabled: false,
  },
];
const settings = {
  enabled: true,
  cancelMinutes: 30,
  reminderMinutes: 30,
  openings: meals.map((m) => ({
    mealId: m.id,
    name: m.name,
    time:
      m.id === "breakfast"
        ? "06:00"
        : m.id === "lunch"
          ? "09:00"
          : m.id === "dinner"
            ? "16:00"
            : "20:00",
    dayOffset: 0,
    cutoff: m.cutoff,
    cutoffOffset: 0,
  })),
};
const user = {
  id: "user-fixture",
  name: "Người đặt",
  email: "fixture@example.invalid",
  phone: "0901234567",
  role: "user",
  active: 1,
};
(async () => {
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
    headless: true,
  });
  try {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => {
      errors.push(e.message);
      console.error("Page error:", e.message);
    });
    page.on("console", (m) => {
      if (m.type() === "error" && !m.text().includes("WebSocket connection"))
        console.error("Browser error:", m.text().slice(0, 200));
    });
    let role = "user",
      quoted = null,
      savedSchedule = null,
      savedSchedules = new Map(),
      savedMenu = null,
      mockNow = new Date().toISOString(),
      catalogHidden = false;
    await page.addInitScript(() => {
      localStorage.setItem(
        "tgbd-location",
        JSON.stringify({
          address: "20 Võ Văn Tần, Quận 3, TP.HCM",
          lat: 10.7817,
          lng: 106.6809,
        }),
      );
    });
    await page.route("**/api/**", async (route) => {
      const request = route.request(),
        url = new URL(request.url()),
        path = url.pathname;
      let data = {};
      if (path === "/api/auth/me")
        data = {
          user: {
            ...user,
            role,
            id: role === "chef" ? "owner-fixture" : user.id,
          },
          chef:
            role === "chef"
              ? { id: "chef-fixture", name: "Bếp Bình Anh", status: "approved" }
              : null,
        };
      else if (path === "/api/clock") data = { serverNow: mockNow };
      else if (path === "/api/home-popups")
        data = {
          settings: {
            version: "fixture",
            frequency: "session",
            priority: "install",
            delaySeconds: 0,
            install: { enabled: false },
            promotion: { enabled: false, startsAt: null, endsAt: null },
          },
          serverNow: new Date().toISOString(),
        };
      else if (path === "/api/notifications")
        data = {
          notifications: [],
          unreadCounts: { total: 0, news: 0, order: 0 },
        };
      else if (path === "/api/push/config") data = { configured: false };
      else if (path === "/api/vouchers")
        data = {
          vouchers: [
            {
              id: "coupon-fixture",
              chef_id: dish.chefId,
              code: "QA5",
              title: "Giảm 5.000đ",
              min_subtotal: 10000,
              discount_amount: 5000,
              expires_at: date + " 23:59:00",
            },
          ],
        };
      else if (path === "/api/catalog")
        data = {
          dishes: catalogHidden
            ? []
            : [
                {
                  ...dish,
                  options: dish.options.map((o) => ({
                    ...o,
                    mode:
                      o.serviceDate === date && mockNow >= at("00:00")
                        ? mockNow < o.opensAt
                          ? "PREORDER"
                          : "REGULAR"
                        : o.mode,
                  })),
                },
                waitingDish,
              ],
          chefs: [],
          meals,
          campaign: null,
          banners: [],
          serverNow: new Date().toISOString(),
          serviceDate: date,
          hasMore: false,
          cursor: null,
        };
      else if (path === "/api/cart/availability")
        data = { unavailableMenuIds: [], unavailableToppings: [] };
      else if (path === "/api/orders/attempt") data = { id: null };
      else if (path === "/api/orders/quote") {
        quoted = request.postDataJSON();
        data = {
          items: quoted.items.map((i) => ({
            ...i,
            price:
              dish.options.find((o) => o.menuId === i.menuId)?.price || 30000,
          })),
          subtotal: quoted.items.reduce(
            (s, i) =>
              s +
              i.quantity *
                (dish.options.find((o) => o.menuId === i.menuId)?.price ||
                  30000),
            0,
          ),
          discount: quoted.voucher === "QA5" ? 5000 : 0,
          deliveryFee: 15000,
          total:
            15000 -
            (quoted.voucher === "QA5" ? 5000 : 0) +
            quoted.items.reduce(
              (s, i) =>
                s +
                i.quantity *
                  (dish.options.find((o) => o.menuId === i.menuId)?.price ||
                    30000),
              0,
            ),
        };
      } else if (path === "/api/chef")
        data = {
          date: url.searchParams.get("date") || today,
          chef: {
            id: "chef-fixture",
            name: "Bếp Bình Anh",
            status: "approved",
            account_no: "0000000000",
          },
          products: [{ id: dish.id, name: dish.name, active: 1 }],
          menu:
            url.searchParams.get("date") === newDate
              ? []
              : [
                  {
                    id: "menu-lunch",
                    product_id: dish.id,
                    meal_id: "lunch",
                    stock: 8,
                    price: 30000,
                    enabled: 1,
                    name: dish.name,
                  },
                ],
          meals: meals.map((m) => ({
            ...m,
            cutoff_time: m.cutoff,
            day_offset: 0,
          })),
          stats: {},
          session: null,
          campaign: null,
        };
      else if (path === "/api/chef/menu") {
        savedMenu = request.postDataJSON();
        data = { ok: true };
      } else if (path === "/api/chef/orders") data = { orders: [] };
      else if (path === "/api/chef/schedules") {
        if (request.method() === "POST") {
          savedSchedule = request.postDataJSON();
          savedSchedules.set(
            savedSchedule.date + savedSchedule.mealId,
            savedSchedule,
          );
          data = { ok: true };
        } else {
          const requestedDate = url.searchParams.get("date");
          data = {
            date: requestedDate,
            settings,
            schedules: [...savedSchedules.values()]
              .filter((s) => s.date === requestedDate)
              .map((s) => ({
                meal_id: s.mealId,
                state: s.state,
                preorder_enabled: s.preorderEnabled,
              })),
            summary: [],
          };
        }
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(data),
      });
    });
    await page.goto(base + "/");
    await page
      .locator(".dish-card")
      .first()
      .waitFor()
      .catch(async (e) => {
        console.log((await page.locator("body").innerText()).slice(0, 2000));
        throw e;
      });
    assert.equal(
      await page.locator(".dish-card").count(),
      1,
      "home avoids repeating the first nearby products in the recommended section",
    );
    assert.equal(
      await page.getByText("Món chưa mở bán", { exact: true }).count(),
      0,
      "cached waiting menus never render as cards",
    );
    assert.equal(
      await page.getByText("Chưa mở bán", { exact: true }).count(),
      0,
    );
    assert.equal(
      await page.locator(".day-selector").count(),
      0,
      "home has no day tabs",
    );
    const near = page.locator(".section").filter({
      has: page.getByRole("heading", { name: "Gần bạn", exact: true }),
    });
    assert.equal(
      await near.locator(".dish-card").count(),
      1,
      "same product is one card across today/tomorrow",
    );
    catalogHidden = true;
    await page.evaluate(() =>
      window.dispatchEvent(new CustomEvent("tgbd:catalog-changed")),
    );
    await page.waitForFunction(
      () => document.querySelectorAll(".dish-card").length === 0,
    );
    catalogHidden = false;
    await page.evaluate(() =>
      window.dispatchEvent(new CustomEvent("tgbd:catalog-changed")),
    );
    await page.locator(".dish-card").first().waitFor();
    await page.locator(".dish-card .add-button").first().click();
    await page.getByText("Đã thêm vào giỏ", { exact: true }).waitFor();
    await page
      .waitForFunction(
        () =>
          JSON.parse(localStorage.getItem("tgbd-cart") || "[]").length === 1,
      )
      .catch(async (error) => {
        console.log("Cart action failed at", page.url());
        console.log((await page.locator("body").innerText()).slice(-2200));
        throw error;
      });
    assert.equal(
      await page.getByRole("dialog").count(),
      0,
      "today adds directly without a schedule chooser",
    );
    const normalCart = await page.evaluate(() =>
      JSON.parse(localStorage.getItem("tgbd-cart")),
    );
    assert.equal(normalCart[0].dish.mode, "REGULAR");
    assert.equal(normalCart[0].dish.deliverySlotId, undefined);
    await page.goto(base + "/checkout");
    await page.getByRole("button", { name: /Tạo đơn ·/ }).waitFor();
    assert.equal(
      await page.getByLabel("Khung giờ giao", { exact: true }).count(),
      0,
    );
    await page.goto(base + "/dishes/" + dish.id);
    await page
      .getByRole("button", { name: "Đặt trước · Ngày mai", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    assert.equal(
      await dialog.getByRole("heading", { name: /Hôm nay/ }).count(),
      0,
      "the open meal today is not a preorder choice",
    );
    await dialog
      .getByText("Ngày mai · " + date.split("-").reverse().join("/"), {
        exact: false,
      })
      .waitFor();
    await dialog.getByText("Bữa sáng", { exact: true }).waitFor();
    await dialog.getByText("Bữa trưa", { exact: true }).waitFor();
    await dialog.getByRole("button", { name: /Bữa trưa/ }).click();
    assert.equal(
      await dialog.locator('input[value="menu-lunch:slot-full"]').isDisabled(),
      true,
    );
    await dialog.locator('input[value="menu-lunch:slot-lunch"]').check();
    await mkdir(".local/preorders-check", { recursive: true });
    await page.screenshot({
      path: ".local/preorders-check/slots-mobile.png",
      fullPage: true,
    });

    await dialog.getByRole("button", { name: /Thêm vào giỏ ·/ }).click();
    const cart = await page.evaluate(() =>
      JSON.parse(localStorage.getItem("tgbd-cart")),
    );
    assert.equal(cart.length, 2);
    assert.equal(cart[0].dish.mode, "REGULAR");
    assert.notEqual(cart[0].groupId, cart[1].groupId);
    assert.equal(cart[1].dish.menuId, "menu-lunch");
    assert.equal(cart[1].dish.deliverySlotId, "slot-lunch");
    const preorderUrl = base + "/checkout?group=" + cart[1].groupId;
    await page.goto(base + "/cart");
    assert.equal(
      await page
        .locator(".user-cart-group")
        .first()
        .waitFor()
        .then(() => page.locator(".user-cart-group").count()),
      2,
    );
    await page
      .locator(".user-cart-group")
      .nth(1)
      .getByRole("link", { name: "Chọn nhóm này", exact: true })
      .click();
    await page.getByRole("link", { name: /Tiếp tục/ }).click();
    await page.getByRole("button", { name: /Tạo đơn ·/ }).waitFor();
    assert.equal(
      await page
        .getByLabel("Ngày giao (theo thực đơn, không thể chỉnh sửa)")
        .count(),
      0,
    );
    assert.equal(
      await page.getByLabel("Địa chỉ chi tiết", { exact: true }).count(),
      0,
    );
    await page
      .locator(".schedule-summary")
      .getByText(date.split("-").reverse().join("/"), { exact: false })
      .waitFor();
    await page.waitForFunction(
      () => !document.querySelector('.summary button[type="submit"]')?.disabled,
    );
    assert.equal(quoted.deliverySlotId, "slot-lunch");
    assert.equal(quoted.serviceDate, date);
    assert.equal(quoted.expectedPreorder, true);
    const layout = await page.evaluate(() => ({
      width: innerWidth,
      scroll: document.documentElement.scrollWidth,
    }));
    assert.ok(
      layout.scroll <= layout.width,
      "checkout must not overflow on mobile",
    );
    await page.screenshot({
      path: ".local/preorders-check/checkout-mobile.png",
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "Mã giảm giá", exact: true })
      .click();
    const coupons = page.getByRole("dialog", { name: "Mã giảm giá" });
    await coupons.locator(".user-voucher").click();
    await coupons.waitFor({ state: "detached" });
    await page.waitForFunction(
      () => !document.querySelector('.summary button[type="submit"]')?.disabled,
    );
    assert.equal(
      await page.getByRole("checkbox", { name: /Giá đã thay đổi/ }).count(),
      0,
      "choosing a voucher recalculates without a surprise-price confirmation",
    );
    assert.notEqual(
      await page.evaluate(() => document.body.style.position),
      "fixed",
      "nested voucher sheet restores page scroll",
    );
    let submittedOrder = null;
    await page.route("**/api/orders", async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      submittedOrder = route.request().postDataJSON();
      // Keep the cart for the remaining checks; no real order is created.
      await route.fulfill({
        status: 409,
        contentType: "application/json",
        body: JSON.stringify({ error: "Kiểm tra địa chỉ giao thành công." }),
      });
    });
    await page.getByRole("button", { name: /Tạo đơn ·/ }).click();
    await page
      .getByText("Kiểm tra địa chỉ giao thành công.", { exact: true })
      .waitFor();
    assert.equal(submittedOrder.address, "20 Võ Văn Tần, Quận 3, TP.HCM");
    assert.equal(submittedOrder.lat, 10.7817);
    assert.equal(submittedOrder.lng, 106.6809);
    assert.equal(submittedOrder.serviceDate, date);
    assert.equal(submittedOrder.deliverySlotId, "slot-lunch");
    role = "chef";
    await page.goto(base + "/chef?tab=menu&day=today");
    await page.getByRole("button", { name: "Thêm món", exact: true }).click();
    const todayForm = page.locator(".menu-product-form");
    await todayForm
      .getByRole("checkbox", {
        name: "Cho phép đặt trước món này vào ngày mai",
      })
      .check();
    await todayForm
      .getByRole("button", { name: "Lưu và đăng ngày mai" })
      .click();
    await todayForm.waitFor({ state: "detached" });
    assert.equal(savedMenu.allowPreorderTomorrow, true);
    assert.equal(savedMenu.date, today);
    await page.goto(base + "/chef?tab=menu&day=tomorrow");
    await page
      .getByRole("button", { name: "Đăng bữa trưa", exact: true })
      .waitFor();
    assert.equal(
      await page.locator(".schedule-settings, .meal-schedule-editor").count(),
      0,
    );
    assert.equal(await page.getByText("Bản nháp", { exact: true }).count(), 0);
    assert.equal(
      await page
        .getByRole("button", { name: "Đăng bữa sáng", exact: true })
        .count(),
      0,
      "empty meals do not show publication controls",
    );
    await page.getByRole("button", { name: "Thêm món", exact: true }).click();
    const menuForm = page.locator(".menu-product-form");
    await menuForm
      .getByRole("checkbox", { name: "Bữa sáng", exact: true })
      .uncheck();
    assert.equal(
      await menuForm
        .getByRole("button", { name: "Lưu vào 0 bữa" })
        .isDisabled(),
      true,
    );
    await menuForm
      .getByRole("checkbox", { name: "Bữa sáng", exact: true })
      .check();
    await menuForm
      .getByRole("checkbox", { name: "Bữa trưa", exact: true })
      .check();
    await menuForm.getByLabel("Số suất bữa sáng", { exact: true }).fill("6");
    await menuForm.getByLabel("Số suất bữa trưa", { exact: true }).fill("9");
    await page.screenshot({
      path: ".local/preorders-check/multi-meal-mobile.png",
      fullPage: true,
    });
    await menuForm.getByRole("button", { name: "Lưu vào 2 bữa" }).click();
    await menuForm.waitFor({ state: "detached" });
    assert.equal(savedMenu.date, date);
    assert.equal(savedMenu.meals.length, 2);
    assert.equal(
      savedMenu.meals.find((m) => m.mealId === "breakfast").stock,
      6,
    );
    assert.equal(savedMenu.meals.find((m) => m.mealId === "lunch").stock, 9);
    assert.equal(
      await page.getByRole("button", { name: "Thêm khung giao" }).count(),
      0,
    );
    assert.equal(
      await page.getByLabel("Tối đa đơn", { exact: true }).count(),
      0,
    );
    await page
      .getByRole("button", { name: "Đăng bữa trưa", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Tạm dừng bữa trưa", exact: true })
      .waitFor();
    assert.equal(savedSchedule.date, date);
    assert.equal(savedSchedule.state, "published");
    assert.equal(savedSchedule.preorderEnabled, true);
    assert.equal(
      savedSchedule.slots,
      undefined,
      "chef does not configure delivery slots",
    );
    await page
      .getByRole("button", { name: "Tạm dừng bữa trưa", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Đăng bữa trưa", exact: true })
      .waitFor();
    assert.equal(savedSchedule.state, "paused");
    await page
      .getByRole("button", { name: "Đăng bữa trưa", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Tạm dừng bữa trưa", exact: true })
      .waitFor();
    const chefLayout = await page.evaluate(() => ({
      width: innerWidth,
      scroll: document.documentElement.scrollWidth,
    }));
    assert.ok(
      chefLayout.scroll <= chefLayout.width,
      "chef schedule must not overflow",
    );
    await page.screenshot({
      path: ".local/preorders-check/chef-mobile.png",
      fullPage: true,
    });
    // Keep the open menu form bound to its original date at midnight.
    await page.getByRole("button", { name: "Thêm món", exact: true }).click();
    await page
      .locator(".menu-product-form")
      .getByLabel("Số suất bữa sáng", { exact: true })
      .fill("17");
    mockNow = at("00:00");
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await page.waitForFunction(
      (d) =>
        [...document.querySelectorAll('a[href*="day=tomorrow"]')].some((p) =>
          p.textContent.includes(d.slice(0, 5)),
        ),
      newDate.split("-").reverse().join("/"),
    );
    assert.equal(
      await page
        .locator(".menu-product-form")
        .getByLabel("Số suất bữa sáng", { exact: true })
        .inputValue(),
      "17",
    );
    await page
      .getByText("Thực đơn đang sửa thuộc ngày", { exact: false })
      .waitFor();
    assert.equal(
      await page.locator(".meal-publication").count(),
      0,
      "no publication controls leak into the new empty tomorrow",
    );
    await page
      .locator(".menu-product-form")
      .getByRole("button", { name: "Lưu vào 1 bữa" })
      .click();
    await page.locator(".menu-product-form").waitFor({ state: "detached" });
    assert.equal(
      savedMenu.date,
      date,
      "dirty form saves original service date after rollover",
    );
    assert.equal(
      await page.locator(".chef-menu-row").count(),
      0,
      "new tomorrow starts empty",
    );
    await page
      .locator(".chef-primary-tabs")
      .getByRole("link", { name: /^Hôm nay/ })
      .click();
    await page.locator(".chef-menu-row").first().waitFor();
    assert.equal(
      await page.locator(".chef-menu-row strong").first().innerText(),
      dish.name,
      "former tomorrow is now today's menu",
    );
    role = "user";
    mockNow = at("07:30");
    await page.goto(preorderUrl);
    await page.getByRole("button", { name: /Tạo đơn ·/ }).waitFor();
    await page.waitForFunction(
      () => !document.querySelector('.summary button[type="submit"]')?.disabled,
    );
    assert.equal(quoted.expectedPreorder, true);
    assert.equal(quoted.deliverySlotId, "slot-lunch");
    assert.equal(
      await page
        .getByRole("button", { name: "Xác nhận lịch giao hôm nay" })
        .count(),
      0,
    );
    await page.goto(base + "/dishes/" + dish.id);
    await page
      .getByRole("button", { name: "Đặt trước · Hôm nay", exact: true })
      .click();
    await dialog
      .getByText(/Hôm nay ·/)
      .first()
      .waitFor();
    assert.equal(
      await dialog.getByText("Bữa sáng", { exact: true }).count(),
      0,
    );
    await dialog.locator('input[value="menu-lunch:slot-lunch"]').check();
    await dialog.locator(".menu-choice-submit").click();
    await page.waitForFunction(() =>
      JSON.parse(localStorage.getItem("tgbd-cart")).some(
        (x) => x.dish.deliverySlotId === "slot-lunch" && x.quantity === 2,
      ),
    );
    mockNow = at("09:05");
    await page.goto(preorderUrl);
    await page
      .getByRole("button", { name: "Xác nhận lịch giao hôm nay" })
      .waitFor();
    await page
      .getByRole("button", { name: "Xác nhận lịch giao hôm nay" })
      .click();
    await page.getByRole("button", { name: /Tạo đơn ·/ }).waitFor();
    assert.equal(
      await page.getByLabel("Khung giờ giao", { exact: true }).count(),
      0,
      "confirmed today cart has no delivery window",
    );
    await page.waitForFunction(
      () => !document.querySelector('.summary button[type="submit"]')?.disabled,
    );
    assert.equal(
      quoted.expectedPreorder,
      false,
      "rollover requires explicit confirmation before normal checkout",
    );
    assert.deepEqual(errors, []);
    console.log(
      "PASS: merged dish UI, grouped slots, full-slot disabled, fixed tomorrow date, cart/quote snapshot, chef publishing and mobile layout.",
    );
    await context.close();
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
