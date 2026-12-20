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
    endsAt: at("11:30"),
    capacity: 10,
    remaining: 9,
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
      if (m.type() === "error")
        console.error("Browser error:", m.text().slice(0, 200));
    });
    let role = "user",
      quoted = null,
      savedSchedule = null;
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
      else if (path === "/api/catalog")
        data = {
          dishes: url.searchParams.get("day") === "tomorrow" ? [dish] : [],
          chefs: [],
          meals,
          campaign: null,
          banners: [],
          serverNow: new Date().toISOString(),
          serviceDate: date,
          hasMore: false,
          cursor: null,
        };
      else if (path === "/api/orders/quote") {
        quoted = request.postDataJSON();
        data = {
          items: [
            { menuId: quoted.items[0].menuId, quantity: 1, price: 30000 },
          ],
          subtotal: 30000,
          discount: 0,
          deliveryFee: 15000,
          total: 45000,
        };
      } else if (path === "/api/chef")
        data = {
          date,
          chef: {
            id: "chef-fixture",
            name: "Bếp Bình Anh",
            status: "approved",
            account_no: "0000000000",
          },
          products: [{ id: dish.id, name: dish.name, active: 1 }],
          menu: [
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
      else if (path === "/api/chef/orders") data = { orders: [] };
      else if (path === "/api/chef/schedules") {
        if (request.method() === "POST") {
          savedSchedule = request.postDataJSON();
          data = { ok: true };
        } else data = { date, settings, schedules: [], summary: [] };
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(data),
      });
    });
    await page.goto(base + "/?day=tomorrow");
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
      2,
      "one card per distinct product per section, not one per meal",
    ); // Near + recommended sections.
    await page.locator(".dish-card .add-button").first().click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await dialog.getByText("Bữa sáng", { exact: true }).waitFor();
    await dialog.getByText("Bữa trưa", { exact: true }).waitFor();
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
    await dialog.getByRole("button", { name: /Đặt trước ·/ }).click();
    const cart = await page.evaluate(() =>
      JSON.parse(localStorage.getItem("tgbd-cart")),
    );
    assert.equal(cart[0].dish.menuId, "menu-lunch");
    assert.equal(cart[0].dish.deliverySlotId, "slot-lunch");
    await page.goto(base + "/checkout");
    await page
      .getByRole("button", { name: "Đặt trước & thanh toán" })
      .waitFor();
    const dateInput = page.getByLabel(
      "Ngày giao (theo thực đơn, không thể chỉnh sửa)",
    );
    assert.equal(await dateInput.getAttribute("readonly"), "");
    assert.equal(
      await dateInput.inputValue(),
      date.split("-").reverse().join("/"),
    );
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
    role = "chef";
    await page.goto(base + "/chef?tab=menu&day=tomorrow");
    await page
      .getByText("Lịch giao · " + date.split("-").reverse().join("/"), {
        exact: false,
      })
      .waitFor();
    const editor = page
      .locator(".meal-schedule-editor")
      .filter({ hasText: "Bữa trưa" });
    await editor.locator("summary").click();
    await editor.getByRole("button", { name: "Thêm khung giao" }).click();
    await editor.locator("select").selectOption("published");
    await editor
      .getByRole("button", { name: "Lưu lịch bữa", exact: true })
      .click();
    await page.getByText("Đã lưu lịch bữa.", { exact: true }).waitFor();
    assert.equal(savedSchedule.date, date);
    assert.equal(savedSchedule.state, "published");
    assert.equal(savedSchedule.slots.length, 1);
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
