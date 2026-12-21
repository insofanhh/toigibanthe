const assert = require("node:assert/strict");
const { mkdir } = require("node:fs/promises");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.TEST_BASE_URL || "http://127.0.0.1:3000";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(base).hostname));
const popupDefaults = {
  version: "date-fixture",
  frequency: "daily",
  priority: "promotion",
  delaySeconds: 2,
  install: {
    enabled: false,
    title: "Cài app",
    description: "",
    showVideo: false,
  },
  promotion: {
    enabled: false,
    title: "",
    description: "",
    imageUrl: "",
    buttonText: "Xem chương trình",
    href: "/offers",
    startsAt: null,
    endsAt: null,
  },
};
async function choose(page, parent, name, option) {
  await parent.getByRole("combobox", { name, exact: true }).click();
  const list = page.getByRole("dialog", { name, exact: true });
  if (name === "Năm") await list.getByRole("searchbox").fill(option);
  await list.getByRole("option", { name: option, exact: true }).click();
  await list.waitFor({ state: "detached" });
}
async function assertPageScrollReleased(page, action) {
  const state = await page.evaluate(() => ({
    position: document.body.style.position,
    top: document.body.style.top,
    scrollHeight: document.documentElement.scrollHeight,
    viewportHeight: innerHeight,
  }));
  assert.notEqual(
    state.position,
    "fixed",
    `${action}: body must not remain fixed (${JSON.stringify(state)})`,
  );
  if (state.scrollHeight > state.viewportHeight + 20) {
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.mouse.move(100, 200);
    await page.mouse.wheel(0, 240);
    await page.waitForFunction(() => window.scrollY > 0, undefined, {
      timeout: 3000,
    });
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  }
}
(async () => {
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
    headless: true,
  });
  try {
    await mkdir(".local/date-check", { recursive: true });
    for (const mobile of [true, false]) {
      const context = await browser.newContext({
        viewport: mobile
          ? { width: 390, height: 844 }
          : { width: 1440, height: 1000 },
        isMobile: mobile,
        hasTouch: mobile,
        reducedMotion: "reduce",
        timezoneId: "Asia/Ho_Chi_Minh",
      });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      let popupPayload, campaignPayload;
      await page.route("**/api/**", async (route) => {
        const request = route.request(),
          url = new URL(request.url()),
          path = url.pathname;
        let data = {},
          status = 200;
        if (path === "/api/auth/me")
          data = {
            user: {
              id: "date-admin",
              name: "Admin",
              role: "admin",
              email: "date@example.invalid",
              active: 1,
            },
            chef: null,
          };
        else if (path === "/api/clock")
          data = { serverNow: new Date().toISOString() };
        else if (path === "/api/notifications")
          data = {
            notifications: [],
            unreadCounts: { total: 0, news: 0, order: 0 },
          };
        else if (
          path.endsWith("/registrations") ||
          path.endsWith("/applications")
        )
          data = { count: 0, ids: [] };
        else if (path === "/api/admin/users/report") {
          status = 503;
          data = { error: "Báo cáo không dùng trong kiểm thử lịch." };
        } else if (path === "/api/admin/users")
          data = { users: [], page: 1, pages: 1, pageSize: 20, total: 0 };
        else if (path === "/api/admin")
          data = {
            meals: [],
            chefs: [],
            campaigns: [],
            delivery: { baseFee: 0, perKm: 0 },
          };
        else if (path === "/api/admin/preorders")
          data = {
            enabled: true,
            openings: [],
            cancelMinutes: 30,
            reminderMinutes: 30,
          };
        else if (path === "/api/admin/home-popups") {
          if (request.method() === "POST")
            popupPayload = request.postDataJSON();
          data = { settings: popupPayload || popupDefaults };
        } else if (path === "/api/admin/campaigns") {
          campaignPayload = request.postDataJSON();
          data = { ok: true };
        }
        await route.fulfill({
          status,
          contentType: "application/json",
          body: JSON.stringify(data),
        });
      });
      await page.goto(base + "/admin?tab=users", {
        waitUntil: "domcontentloaded",
      });
      const from = page.getByRole("button", { name: "Từ ngày", exact: true });
      await from.click();
      let picker = page.getByRole("dialog", { name: "Từ ngày", exact: true });
      await picker.waitFor();
      await picker
        .getByRole("button", { name: "Đóng lịch", exact: true })
        .click();
      await picker.waitFor({ state: "detached" });
      await assertPageScrollReleased(page, "close calendar at page top");
      await from.click();
      picker = page.getByRole("dialog", { name: "Từ ngày", exact: true });
      await picker.waitFor();
      await choose(page, picker, "Năm", "2024");
      await choose(page, picker, "Tháng", "Tháng 2");
      await picker
        .getByRole("gridcell", { name: "Chọn ngày 29/02/2024", exact: true })
        .click();
      const bounds = await picker.boundingBox();
      assert.ok(
        bounds.x >= 0 && bounds.x + bounds.width <= (mobile ? 391 : 1441),
      );
      await page.screenshot({
        path: `.local/date-check/calendar-${mobile ? "mobile" : "desktop"}.png`,
      });
      await picker
        .getByRole("button", { name: "Áp dụng", exact: true })
        .click();
      await picker.waitFor({ state: "detached" });
      await assertPageScrollReleased(
        page,
        "apply calendar after nested month/year pickers",
      );
      assert.equal(await from.innerText(), "29/02/2024");
      const form = page.locator("form").filter({ has: from });
      assert.equal(
        await form.evaluate((f) => new FormData(f).get("from")),
        "2024-02-29",
      );
      await from.click();
      picker = page.getByRole("dialog", { name: "Từ ngày", exact: true });
      await picker
        .getByLabel("Ngày/tháng/năm", { exact: true })
        .fill("31/02/2024");
      assert.equal(
        await picker
          .getByRole("button", { name: "Áp dụng", exact: true })
          .isDisabled(),
        true,
      );
      await picker
        .getByLabel("Ngày/tháng/năm", { exact: true })
        .fill("28/02/2024");
      await picker
        .getByRole("gridcell", { name: "Chọn ngày 28/02/2024", exact: true })
        .press("ArrowRight");
      assert.equal(
        await picker.getByLabel("Ngày/tháng/năm", { exact: true }).inputValue(),
        "29/02/2024",
      );
      await picker
        .getByRole("button", { name: "Đóng lịch", exact: true })
        .click();
      await picker.waitFor({ state: "detached" });
      await assertPageScrollReleased(
        page,
        "close calendar after keyboard changes",
      );
      await form.getByRole("button", { name: "Áp dụng", exact: true }).click();
      await page.waitForURL(
        (url) => url.searchParams.get("ufrom") === "2024-02-29",
      );
      const to = page.getByRole("button", { name: "Đến ngày", exact: true });
      const maximum = await page
        .locator('input.ui-date-native[name="to"]')
        .getAttribute("max");
      await to.click();
      picker = page.getByRole("dialog", { name: "Đến ngày", exact: true });
      const future = new Date(maximum + "T12:00:00Z");
      future.setUTCDate(future.getUTCDate() + 1);
      const next = future
        .toISOString()
        .slice(0, 10)
        .split("-")
        .reverse()
        .join("/");
      assert.equal(
        await picker
          .getByRole("gridcell", { name: "Chọn ngày " + next, exact: true })
          .isDisabled(),
        true,
      );
      await picker
        .getByRole("button", { name: "Đóng lịch", exact: true })
        .click();

      // Required native constraints still work when the OS picker is replaced.
      await page.goto(base + "/admin?tab=sale", {
        waitUntil: "domcontentloaded",
      });
      await page
        .getByRole("button", { name: "Tạo sự kiện", exact: true })
        .click();
      await page
        .getByLabel("Tên sự kiện", { exact: true })
        .fill("Kiểm tra lịch");
      await page
        .getByRole("button", { name: "Tạo & bật sự kiện", exact: true })
        .click();
      await page.getByRole("dialog").waitFor();
      assert.equal(
        await page.getByRole("dialog").count(),
        1,
        "multiple required dates open only one calendar",
      );
      assert.equal(campaignPayload, undefined);
      await page
        .getByRole("dialog")
        .getByRole("button", { name: "Đóng lịch", exact: true })
        .click();

      // Controlled optional datetime: enter a leap day, set time, save, then clear it.
      await page.goto(base + "/admin?tab=settings", {
        waitUntil: "domcontentloaded",
      });
      const starts = page.getByRole("button", {
        name: "Bắt đầu (không bắt buộc)",
        exact: true,
      });
      await starts.scrollIntoViewIfNeeded();
      const scrollBeforeDateTime = await page.evaluate(() => window.scrollY);
      await starts.click();
      picker = page.getByRole("dialog", {
        name: "Bắt đầu (không bắt buộc)",
        exact: true,
      });
      await picker
        .getByLabel("Ngày/tháng/năm", { exact: true })
        .fill("29/02/2028");
      await choose(page, picker, "Giờ", "09");
      await choose(page, picker, "Phút", "35");
      await page.screenshot({
        path: `.local/date-check/datetime-${mobile ? "mobile" : "desktop"}.png`,
      });
      await picker
        .getByRole("button", { name: "Áp dụng", exact: true })
        .click();
      await picker.waitFor({ state: "detached" });
      assert.ok(
        Math.abs(
          (await page.evaluate(() => window.scrollY)) - scrollBeforeDateTime,
        ) <= 2,
        "nested hour/minute selectors preserve the scrolled page position",
      );
      await assertPageScrollReleased(
        page,
        "apply datetime after nested hour/minute pickers",
      );
      assert.equal(await starts.innerText(), "29/02/2028 · 09:35");
      await page
        .getByRole("button", { name: "Lưu cài đặt popup", exact: true })
        .click();
      await page
        .getByText("Đã lưu cài đặt popup trang chủ.", { exact: true })
        .waitFor();
      assert.equal(popupPayload.promotion.startsAt, "2028-02-29T02:35:00.000Z");
      await starts.click();
      picker = page.getByRole("dialog", {
        name: "Bắt đầu (không bắt buộc)",
        exact: true,
      });
      await picker
        .getByRole("button", { name: "Xóa ngày", exact: true })
        .click();
      await picker.waitFor({ state: "detached" });
      await assertPageScrollReleased(page, "clear date");
      assert.equal(await starts.innerText(), "dd/mm/yyyy · hh:mm");
      await Promise.all([
        page.waitForResponse(
          (response) =>
            response.url().endsWith("/api/admin/home-popups") &&
            response.request().method() === "POST",
        ),
        page
          .getByRole("button", { name: "Lưu cài đặt popup", exact: true })
          .click(),
      ]);
      assert.equal(popupPayload.promotion.startsAt, null);
      // Repeated open/Escape must not leak a lock.
      for (let i = 0; i < 3; i++) {
        await starts.click();
        picker = page.getByRole("dialog", {
          name: "Bắt đầu (không bắt buộc)",
          exact: true,
        });
        await picker.getByRole("gridcell", { selected: true }).press("Escape");
        await picker.waitFor({ state: "detached" });
        await assertPageScrollReleased(page, "repeated Escape " + i);
      }
      assert.deepEqual(errors, []);
      await context.close();
    }
    console.log(
      "PASS: mobile/desktop calendars, leap day, date limits, keyboard, required fields, form values and controlled datetime save/clear.",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
