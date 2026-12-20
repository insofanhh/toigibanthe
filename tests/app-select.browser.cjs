const assert = require("node:assert/strict");
const { mkdir } = require("node:fs/promises");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.TEST_BASE_URL || "http://127.0.0.1:3000";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(base).hostname));
const banks = [
  "VietinBank",
  "Vietcombank",
  "MBBank",
  "ACB",
  "VPBank",
  "TPBank",
  "MSB",
  "NamABank",
  "Liên Việt Post Bank",
  "BIDV",
  "Sacombank",
  "Techcombank",
].map((name, index) => ({
  name,
  shortName: name,
  bin: String(970400 + index),
}));
const location = {
  address: "20 Võ Văn Tần, Quận 3, TP.HCM",
  lat: 10.7817,
  lng: 106.6809,
};
const chef = {
  id: "select-chef",
  status: "approved",
  name: "Bếp Bình Anh",
  account_no: "00000000",
  account_name: "BINH ANH",
  ...location,
  area: "Quận 3",
  radius_km: 5,
  bio: "Bếp thử nghiệm",
};
const customer = {
  id: "select-user",
  name: "User kiểm thử",
  email: "select@example.invalid",
  role: "user",
  active: 1,
  completed_orders: 0,
  food_value: 0,
  created_at: new Date().toISOString(),
};

(async () => {
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
    headless: true,
  });
  try {
    await mkdir(".local/select-check", { recursive: true });
    for (const mobile of [true, false]) {
      const context = await browser.newContext({
        viewport: mobile
          ? { width: 390, height: 844 }
          : { width: 1440, height: 1000 },
        isMobile: mobile,
        hasTouch: mobile,
        reducedMotion: "reduce",
      });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      let role = "chef",
        savedDefault = false,
        bankPayload,
        rolePayload;
      await context.addInitScript(
        (location) =>
          localStorage.setItem("tgbd-location", JSON.stringify(location)),
        location,
      );
      await page.route("**/api/**", async (route) => {
        const request = route.request(),
          url = new URL(request.url()),
          path = url.pathname;
        let data = {},
          status = 200;
        if (path === "/api/auth/me")
          data = {
            user: {
              id: "select-owner",
              role,
              active: 1,
              name: "Bình Anh",
              email: "owner@example.invalid",
              phone: "0901234567",
            },
            chef: role === "chef" ? chef : null,
          };
        else if (path === "/api/clock")
          data = { serverNow: new Date().toISOString() };
        else if (path === "/api/notifications")
          data = {
            notifications: [],
            unreadCounts: { total: 0, news: 0, order: 0 },
          };
        else if (path === "/api/banks") {
          if (savedDefault)
            await new Promise((resolve) => setTimeout(resolve, 150));
          data = { banks };
        } else if (path === "/api/chef")
          data = {
            date: url.searchParams.get("date"),
            chef: { ...chef, bank_bin: savedDefault ? banks[1].bin : "" },
            products: [],
            menu: [],
            meals: [],
            assets: [],
            stats: {},
            session: null,
          };
        else if (path === "/api/chef/orders") data = { orders: [] };
        else if (path === "/api/chef/sepay")
          data = {
            configured: false,
            enabled: false,
            webhookUrl: base + "/api/webhook",
            transactions: [],
          };
        else if (path === "/api/chef/bank") {
          bankPayload = request.postDataJSON();
          data = { ok: true };
        } else if (
          path.endsWith("/registrations") ||
          path.endsWith("/applications")
        )
          data = { count: 0, ids: [] };
        else if (path === "/api/admin/users/report") {
          status = 503;
          data = { error: "Báo cáo không dùng trong kiểm thử dropdown." };
        } else if (path === "/api/admin/users")
          data = {
            users: [customer],
            total: 1,
            page: 1,
            pageSize: 20,
            pages: 1,
          };
        else if (path === "/api/admin/users/" + customer.id) {
          rolePayload = request.postDataJSON();
          data = { ok: true };
        }
        await route.fulfill({
          status,
          contentType: "application/json",
          body: JSON.stringify(data),
        });
      });
      await page.goto(base + "/chef?tab=settings", {
        waitUntil: "domcontentloaded",
      });
      const bank = page.getByRole("combobox", {
        name: "Ngân hàng",
        exact: true,
      });
      await bank.waitFor();
      const form = page.locator("form").filter({ has: bank });
      await form
        .getByRole("button", { name: "Lưu tài khoản", exact: true })
        .click();
      let picker = page.getByRole("dialog", { name: "Ngân hàng", exact: true });
      await picker.waitFor();
      assert.equal(
        bankPayload,
        undefined,
        "required bank blocks form submission",
      );
      await picker.getByRole("searchbox").fill("lien viet");
      await picker
        .getByRole("option", { name: "Liên Việt Post Bank", exact: true })
        .waitFor();
      assert.equal(
        await picker.getByRole("option").count(),
        1,
        "search ignores Vietnamese accents",
      );
      await picker.getByRole("searchbox").fill("not-a-bank");
      await picker.getByText("Không tìm thấy kết quả.").waitFor();
      await picker.getByRole("searchbox").fill("tpbank");
      const bounds = await picker.boundingBox();
      assert.ok(
        bounds.x >= 0 && bounds.x + bounds.width <= (mobile ? 390 : 1440) + 1,
      );
      if (mobile)
        assert.ok(
          Math.abs(bounds.y + bounds.height - 844) < 2,
          "mobile picker sits at screen bottom",
        );
      await page.screenshot({
        path: `.local/select-check/bank-${mobile ? "mobile" : "desktop"}.png`,
      });
      await picker.getByRole("option", { name: "TPBank", exact: true }).click();
      await picker.waitFor({ state: "detached" });
      assert.equal(await bank.innerText(), "TPBank");
      assert.equal(
        await form.evaluate((element) => new FormData(element).get("bank")),
        banks[5].bin,
      );
      await Promise.all([
        page.waitForResponse(
          (response) =>
            response.url().endsWith("/api/chef/bank") &&
            response.request().method() === "POST",
        ),
        form
          .getByRole("button", { name: "Lưu tài khoản", exact: true })
          .click(),
      ]);
      assert.equal(bankPayload.bankBin, banks[5].bin);
      assert.equal(bankPayload.bankName, "TPBank");
      await form.evaluate((element) => element.reset());
      await page.waitForFunction(
        () => document.querySelector('select[name="bank"]').value === "",
      );
      assert.equal(await bank.innerText(), "Chọn ngân hàng");
      await bank.click();
      picker = page.getByRole("dialog", { name: "Ngân hàng", exact: true });
      await picker.getByRole("listbox").press("End");
      await picker.getByRole("listbox").press("Enter");
      await picker.waitFor({ state: "detached" });
      assert.equal(
        await bank.innerText(),
        "Techcombank",
        "keyboard selection updates uncontrolled form",
      );
      savedDefault = true;
      await page.goto(base + "/chef?tab=settings", {
        waitUntil: "domcontentloaded",
      });
      await bank.getByText("Vietcombank", { exact: true }).waitFor({timeout: 10000}).catch(async (error) => {
        console.log(await page.locator('select[name="bank"]').evaluate((s) => ({value:s.value, labels:s.labels?.[0]?.textContent, options:[...s.options].map((o) => ({value:o.value, default:o.defaultSelected}))})));
        await page.screenshot({path: ".local/select-check/default-error.png"});
        throw error;
      });
      assert.equal(
        await form.evaluate((element) => new FormData(element).get("bank")),
        banks[1].bin,
        "saved bank is selected after async options arrive",
      );

      // Exercise a controlled dropdown inside an existing admin modal.
      role = "admin";
      await page.goto(base + "/admin?tab=users", {
        waitUntil: "domcontentloaded",
      });
      await page
        .getByRole("button", { name: "Phân quyền", exact: true })
        .click();
      const parent = page.getByRole("dialog", {
        name: "Phân quyền tài khoản",
        exact: true,
      });
      await parent.waitFor();
      const roles = parent.getByRole("combobox", {
        name: "Vai trò",
        exact: true,
      });
      await roles.click();
      picker = page.getByRole("dialog", { name: "Vai trò", exact: true });
      await picker.waitFor();
      assert.equal(
        await picker
          .getByRole("option", { name: "Chef", exact: true })
          .isDisabled(),
        true,
      );
      await picker.getByRole("listbox").press("Escape");
      await picker.waitFor({ state: "detached" });
      assert.equal(
        await parent.isVisible(),
        true,
        "Escape closes only the top picker",
      );
      await roles.click();
      picker = page.getByRole("dialog", { name: "Vai trò", exact: true });
      await picker.getByRole("option", { name: "Admin", exact: true }).click();
      assert.equal(await roles.innerText(), "Admin");
      await page.screenshot({
        path: `.local/select-check/role-${mobile ? "mobile" : "desktop"}.png`,
      });
      await parent
        .getByRole("button", { name: "Xác nhận đổi quyền", exact: true })
        .click();
      await parent.waitFor({ state: "detached" });
      assert.equal(rolePayload.role, "admin");
      assert.deepEqual(errors, []);
      await context.close();
    }
    console.log(
      "PASS: shared mobile/desktop pickers, search, keyboard, FormData, required validation, reset, controlled roles, disabled options and nested dialogs.",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
