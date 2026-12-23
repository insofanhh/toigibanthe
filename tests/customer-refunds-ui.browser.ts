import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { mkdir, writeFile } from "node:fs/promises";
import { exec, rows, pool, sqlDate, transaction } from "../src/lib/db";
import { authenticatedFixture } from "./authenticated-fixture";
import { reviewPaymentException } from "../src/lib/payment-requests";
import { refundAdminAction } from "../src/lib/refund-cases";
const require = createRequire(import.meta.url),
  { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.TEST_BASE_URL || "http://127.0.0.1:3210",
  out = process.env.TEST_OUTPUT || ".local/customer-refunds-ui-qa/screenshots";
assert.equal(new URL(process.env.DATABASE_URL!).hostname, "127.0.0.1");
assert.equal(
  new URL(process.env.DATABASE_URL!).port,
  process.env.TEST_MYSQL_PORT || "3307",
);
assert.equal(new URL(base).hostname, "127.0.0.1");
const browser = await chromium.launch({
  headless: true,
  ...(process.env.TEST_BROWSER_PATH
    ? { executablePath: process.env.TEST_BROWSER_PATH }
    : { channel: process.env.BROWSER_CHANNEL || "msedge" }),
});
const actors: any[] = [],
  cases: any[] = [],
  checks: string[] = [],
  errors: string[] = [];
const chefId = randomUUID(),
  asset = randomUUID();
let orderSerial = 0;
async function check(name: string, run: () => Promise<void>) {
  await run();
  checks.push(name);
  console.log("PASS", checks.length, name);
}
async function poll(
  run: () => Promise<unknown>,
  expected: unknown,
  timeout = 12000,
) {
  let value;
  const end = Date.now() + timeout;
  do {
    value = await run();
    if (JSON.stringify(value) === JSON.stringify(expected)) return;
    await new Promise((r) => setTimeout(r, 100));
  } while (Date.now() < end);
  assert.deepEqual(value, expected);
}
async function fixture(
  options: {
    who?: number;
    status?: string;
    kind?: string;
    mandatory?: boolean;
    amount?: number;
    response?: string;
    overdue?: boolean;
    note?: string;
    offset?: number;
  } = {},
) {
  const id = randomUUID(),
    orderId = randomUUID(),
    code = randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase(),
    owner = actors[options.who || 0].user;
  const status = options.status || "REVIEW",
    amount = options.amount || 74000,
    kind = options.kind || "REFUND",
    response = options.response || "UNKNOWN",
    at = sqlDate(
      new Date(Date.now() - (options.offset ?? orderSerial++) * 1000),
    );
  await exec("INSERT INTO orders SET ?", [
    {
      id: orderId,
      code,
      user_id: owner.id,
      chef_id: chefId,
      meal_id: "lunch",
      status: "CANCELLED",
      payment_status: "REFUND_PENDING",
      subtotal: amount,
      delivery_fee: 0,
      total: amount,
      recipient: owner.name,
      phone: "0901234567",
      address: "Địa chỉ QA",
      lat: 0,
      lng: 0,
      chef_lat: 0,
      chef_lng: 0,
      distance_km: 0,
      bank_bin: "970436",
      bank_name: "QA",
      account_no: "123456789",
      account_name: "QA",
      transfer_content: "TGBD" + code,
      idempotency_key: randomUUID(),
      expires_at: sqlDate(new Date(Date.now() + 600000)),
      payment_confirmed_at: at,
      created_at: at,
      updated_at: at,
    },
  ]);
  await exec("INSERT INTO payment_exceptions VALUES (?,?,?,?,?,?,?,?)", [
    id,
    orderId,
    owner.id,
    kind,
    amount,
    options.note || "Yêu cầu hoàn tiền do đơn bị hủy",
    status,
    at,
  ]);
  await exec(
    "INSERT INTO payment_request_details (exception_id,order_id,contact_phone,resolution_type,evidence_asset_id,resolution_note,submitted_at) VALUES (?,?,?,?,?,?,?)",
    [
      id,
      orderId,
      "0901234567",
      status === "REVIEW" || status === "REFUNDED" ? "REFUNDED" : null,
      status === "REVIEW" || status === "REFUNDED" ? asset : null,
      "Biên lai QA",
      at,
    ],
  );
  await exec(
    "INSERT INTO refund_followups (exception_id,chef_id,mandatory,hours_limit,due_at,block_at) VALUES (?,?,?,24,?,?)",
    [
      id,
      chefId,
      options.mandatory === false ? 0 : 1,
      ["REFUNDED", "RESOLVED"].includes(status)
        ? null
        : sqlDate(new Date(Date.now() + (options.overdue ? -60000 : 86400000))),
      options.overdue ? sqlDate(new Date(Date.now() - 60000)) : null,
    ],
  );
  await exec(
    "INSERT INTO refund_receipts (exception_id,expected_amount,response,received_amount,confirmed_at,confirmed_by,updated_at) VALUES (?,?,?,?,?,?,?)",
    [
      id,
      amount,
      response,
      response === "FULL" ? amount : response === "PARTIAL" ? 20000 : null,
      response !== "UNKNOWN" ? at : null,
      response !== "UNKNOWN" ? owner.id : null,
      at,
    ],
  );
  cases.push({ id, orderId, code, amount, owner });
  return cases.at(-1);
}
async function receipt(id: string) {
  return (
    await rows<any>(
      "SELECT response,received_amount FROM refund_receipts WHERE exception_id=?",
      [id],
    )
  )[0];
}
async function rolePage(who: number, width = 390) {
  const c = await browser.newContext({
    viewport: { width, height: 844 },
    hasTouch: width < 600,
    isMobile: width < 600,
  });
  await c.addCookies([
    {
      name: "tgbd_session",
      value: actors[who].cookie.split("=")[1],
      url: base,
    },
  ]);
  const p = await c.newPage();
  p.setDefaultTimeout(12000);
  p.on("pageerror", (e: Error) => errors.push(e.message));
  return p;
}
function tab(p: any, name: string) {
  return p
    .getByRole("navigation", { name: "Nhóm đối soát" })
    .getByRole("link", { name: new RegExp("^" + name) });
}
function card(p: any, id: string) {
  return p.locator('.customer-refund-card[data-request="' + id + '"]');
}
async function choose(p: any, response: string, amount?: string) {
  const d = p.getByRole("dialog", { name: "Xác nhận tiền hoàn", exact: true });
  await d.getByLabel(response, { exact: true }).check();
  if (amount !== undefined)
    await d.locator('input[name="received-amount"]').fill(amount);
  await d.getByRole("button", { name: "Tiếp tục", exact: true }).click();
  return d;
}
try {
  await mkdir(out, { recursive: true });
  for (const role of ["user", "chef", "admin", "user", "user"] as const) {
    const f = await authenticatedFixture(
      randomUUID() + "@customer-refund-ui.invalid",
      "Refund UI QA " + role,
    );
    await exec("UPDATE users SET role=?,phone='0901234567' WHERE id=?", [
      role,
      f.user.id,
    ]);
    f.user.role = role;
    actors.push(f);
  }
  await exec(
    "INSERT INTO chefs (id,user_id,name,bio,address,area,lat,lng,status,created_at) VALUES (?,?,?,?,?,?,0,0,'approved',?)",
    [
      chefId,
      actors[1].user.id,
      "Cơm nhà - Mỹ Đình",
      "QA",
      "Địa chỉ QA",
      "Khu vực QA",
      sqlDate(),
    ],
  );
  await exec("INSERT INTO assets VALUES (?,?,?,?,?,?,?,?)", [
    asset,
    actors[1].user.id,
    "document",
    "/qa-refund-proof",
    "qa-refund-proof",
    "image/webp",
    "proof.webp",
    sqlDate(),
  ]);
  const initial = [
      await fixture(),
      await fixture({ amount: 69000 }),
      await fixture({ amount: 69000 }),
    ],
    p = await rolePage(0);
  let receiptPosts = 0,
    fileRequests = 0;
  p.on("request", (r: any) => {
    if (r.url().includes("/receipt") && r.method() === "POST") receiptPosts++;
    if (r.url().includes("/api/files/")) fileRequests++;
  });
  await check(
    "R01/03 tabs match system UI and 0/3/0 default selects confirmation",
    async () => {
      await p.goto(base + "/me/refunds");
      await poll(() => p.locator(".customer-refund-card").count(), 3);
      assert.equal(
        await tab(p, "Cần xác nhận").getAttribute("aria-current"),
        "page",
      );
      assert.ok(
        (await tab(p, "Cần xác nhận").getAttribute("aria-label"))?.includes(
          "3 yêu cầu",
        ),
      );
      assert.equal(
        await p.getByText("Khách chưa xác nhận", { exact: true }).count(),
        0,
      );
      await p.waitForFunction(
        "document.getAnimations().filter(a => a.effect?.getComputedTiming().iterations !== Infinity).every(a => a.playState !== 'running')",
      );
      await p.screenshot({ path: out + "/list-confirm-390.png", fullPage: true });
      await tab(p, "Đang xử lý").click();
      await p
        .getByText("Chưa có yêu cầu trong mục này", { exact: true })
        .waitFor();
      await tab(p, "Cần xác nhận").click();
      await poll(() => p.locator(".customer-refund-card").count(), 3);
    },
  );
  await check(
    "R16 sheet cancellation restores scrolling and focus without saving",
    async () => {
      await p.evaluate(() => scrollTo(0, 100));
      const y = await p.evaluate(() => scrollY);
      const trigger = card(p, initial[0].id).getByRole("button", {
        name: "Xác nhận tiền hoàn",
        exact: true,
      });
      await trigger.click();
      const d = p.getByRole("dialog");
      assert.equal(
        await d
          .getByRole("button", { name: "Tiếp tục", exact: true })
          .isDisabled(),
        true,
      );
      assert.equal(await d.locator('input[type="radio"]:checked').count(), 0);
      await d.getByRole("button", { name: "Đóng", exact: true }).click();
      await poll(() => p.locator("dialog[open]").count(), 0);
      assert.notEqual(
        await p.evaluate(() => getComputedStyle(document.body).overflow),
        "hidden",
      );
      assert.equal(
        await trigger.evaluate(
          (e: HTMLElement) => document.activeElement === e,
        ),
        true,
      );
      assert.ok(Math.abs((await p.evaluate(() => scrollY)) - y) < 3);
      assert.equal(receiptPosts, 0);
    },
  );
  await check(
    "R04/07 full receipt uses two steps and duplicate clicks save once",
    async () => {
      await card(p, initial[0].id)
        .getByRole("button", { name: "Xác nhận tiền hoàn", exact: true })
        .click();
      const d = await choose(p, "Đã nhận đủ tiền");
      await d.getByText(/Chỉ xác nhận khi tiền đã vào tài khoản/).waitFor();
      await d
        .getByRole("button", { name: "Xác nhận đã nhận đủ", exact: true })
        .evaluate((b: HTMLButtonElement) => {
          b.click();
          b.click();
        });
      await poll(async () => (await receipt(initial[0].id)).response, "FULL");
      await poll(() => p.locator(".customer-refund-card").count(), 2);
      assert.equal(
        await tab(p, "Cần xác nhận").getAttribute("aria-current"),
        "page",
      );
      assert.equal(receiptPosts, 1);
    },
  );
  await check(
    "R04/05 partial validation, remaining amount and transfer to active",
    async () => {
      await card(p, initial[1].id)
        .getByRole("button", { name: "Xác nhận tiền hoàn", exact: true })
        .click();
      let d = p.getByRole("dialog");
      await d.getByLabel("Mới nhận một phần", { exact: true }).check();
      for (const value of ["0", "-1", "69000", "69001", "1.5"]) {
        await d.locator('input[name="received-amount"]').fill(value);
        await d.getByRole("button", { name: "Tiếp tục", exact: true }).click();
        await d.getByRole("alert").waitFor();
        assert.equal(receiptPosts, 1);
      }
      await d.locator('input[name="received-amount"]').fill("20000");
      await d.getByRole("button", { name: "Tiếp tục", exact: true }).click();
      await p.screenshot({
        path: out + "/sheet-partial-390.png",
        fullPage: true,
      });
      await d
        .getByRole("button", {
          name: "Gửi phản hồi nhận một phần",
          exact: true,
        })
        .click();
      await poll(
        async () => (await receipt(initial[1].id)).response,
        "PARTIAL",
      );
      await poll(() => p.locator(".customer-refund-card").count(), 1);
    },
  );
  await check(
    "R04/10 no receipt opens one dispute without switching selected tab",
    async () => {
      await card(p, initial[2].id)
        .getByRole("button", { name: "Xác nhận tiền hoàn", exact: true })
        .click();
      const d = await choose(p, "Chưa nhận tiền");
      await d
        .getByRole("button", { name: "Báo chưa nhận tiền", exact: true })
        .click();
      await poll(
        async () => (await receipt(initial[2].id)).response,
        "NOT_RECEIVED",
      );
      await p
        .getByText("Chưa có yêu cầu trong mục này", { exact: true })
        .waitFor();
      assert.equal(
        await tab(p, "Cần xác nhận").getAttribute("aria-current"),
        "page",
      );
      await tab(p, "Đang xử lý").click();
      await poll(() => p.locator(".customer-refund-card").count(), 3);
      await card(p, initial[1].id)
        .getByText(/Đã nhận 20.000đ.*Còn thiếu 49.000đ/)
        .waitFor();
      assert.equal(
        await card(p, initial[1].id)
          .getByRole("button", { name: "Xác nhận tiền hoàn", exact: true })
          .count(),
        0,
      );
    },
  );
  await check(
    "R08/09 approved history never impersonates customer confirmation",
    async () => {
      await reviewPaymentException(actors[2].user, initial[0].id, {
        action: "APPROVE",
        note: "Đã kiểm tra chứng từ QA",
      });
      const silent = await fixture({ status: "REFUNDED" });
      await tab(p, "Lịch sử").click();
      await card(p, silent.id)
        .getByText("Hệ thống đã duyệt hồ sơ.", { exact: true })
        .waitFor();
      assert.equal(
        await card(p, silent.id)
          .getByText(/Bạn đã.*nhận đủ/)
          .count(),
        0,
      );
      await card(p, initial[0].id)
        .getByText("Bạn đã xác nhận nhận đủ tiền.", { exact: true })
        .waitFor();
      await card(p, silent.id)
        .getByRole("link", { name: /Xem chi tiết/ })
        .click();
      await p
        .getByRole("button", { name: "Xác nhận tiền hoàn", exact: true })
        .click();
      assert.equal(await p.getByRole("dialog").getByRole("radio").count(), 1);
      await p
        .getByRole("dialog")
        .getByRole("button", { name: "Để sau", exact: true })
        .click();
    },
  );
  await check(
    "R06 version and amount changes reset review without discarding valid input",
    async () => {
      const v = await fixture();
      await p.goto(base + "/me/refunds/" + v.id);
      await p
        .getByRole("button", { name: "Xác nhận tiền hoàn", exact: true })
        .click();
      let d = await choose(p, "Mới nhận một phần", "15000");
      await refundAdminAction(actors[2].user, v.id, {
        action: "CONTACT",
        party: "chef",
        outcome: "NO_ANSWER",
        note: "Liên hệ QA chưa nghe máy",
        expectedVersion: 0,
        requestKey: randomUUID(),
      });
      await d.getByText(/Thông tin hồ sơ vừa thay đổi/).waitFor();
      await d.getByRole("button", { name: "Tiếp tục", exact: true }).waitFor();
      assert.equal(
        await d.locator('input[name="received-amount"]').inputValue(),
        "15000",
      );
      await d.getByRole("button", { name: "Tiếp tục", exact: true }).click();
      await transaction(async (db) => {
        await rows(
          "SELECT id FROM orders WHERE id=? FOR UPDATE",
          [v.orderId],
          db,
        );
        await exec(
          "UPDATE payment_exceptions SET amount=75000 WHERE id=?",
          [v.id],
          db,
        );
        await exec(
          "UPDATE refund_receipts SET expected_amount=75000,amount_version=amount_version+1,version=version+1 WHERE exception_id=?",
          [v.id],
          db,
        );
      });
      await p.evaluate(() => window.dispatchEvent(new Event("focus")));
      await d
        .locator(".customer-refund-sheet-context")
        .getByText("75.000đ", { exact: true })
        .waitFor();
      await d.getByRole("button", { name: "Tiếp tục", exact: true }).waitFor();
      assert.equal(
        await d.locator('input[name="received-amount"]').inputValue(),
        "15000",
      );
      await d.getByRole("button", { name: "Đóng", exact: true }).click();
      assert.equal((await receipt(v.id)).response, "UNKNOWN");
    },
  );
  await check(
    "R07 lost response reconciles server state without a second financial confirmation",
    async () => {
      const v = await fixture();
      await p.goto(base + "/me/refunds/" + v.id);
      let intercepted = 0;
      await p.route(
        "**/api/me/refunds/" + v.id + "/receipt",
        async (route: any) => {
          intercepted++;
          await route.fetch();
          await route.abort("failed");
        },
      );
      await p
        .getByRole("button", { name: "Xác nhận tiền hoàn", exact: true })
        .click();
      const d = await choose(p, "Đã nhận đủ tiền");
      await d
        .getByRole("button", { name: "Xác nhận đã nhận đủ", exact: true })
        .click();
      await poll(async () => (await receipt(v.id)).response, "FULL");
      await d.getByText(/Yêu cầu này đã được cập nhật/).waitFor();
      assert.equal(intercepted, 1);
      await d.getByRole("button", { name: "Đóng", exact: true }).click();
      await p.unroute("**/api/me/refunds/" + v.id + "/receipt");
      assert.equal(
        Number(
          (
            await rows<any>(
              "SELECT COUNT(*) n FROM refund_case_events WHERE exception_id=? AND action='RECEIPT'",
              [v.id],
            )
          )[0].n,
        ),
        1,
      );
      assert.equal(
        await p
          .getByRole("button", { name: "Xác nhận tiền hoàn", exact: true })
          .count(),
        0,
      );
    },
  );
  await check(
    "R11/12 overdue full receipt asks for evidence while non-refund cases have no payment CTA",
    async () => {
      const v = await fixture({
        status: "OPEN",
        response: "FULL",
        overdue: true,
      });
      await p.goto(base + "/me/refunds/" + v.id);
      await p.getByText("Chờ chứng từ", { exact: true }).waitFor();
      await p
        .locator(".customer-refund-deadline")
        .getByText(/Bếp bổ sung chứng từ/)
        .waitFor();
      assert.equal(
        await p
          .getByRole("button", { name: "Nhờ hệ thống hỗ trợ", exact: true })
          .count(),
        0,
      );
      const ordinary = await fixture({
        status: "OPEN",
        kind: "WRONG_REFERENCE",
        mandatory: false,
      });
      await p.goto(base + "/me/refunds/" + ordinary.id);
      await p.getByText("Số tiền đối soát", { exact: true }).waitFor();
      assert.equal(
        await p
          .getByRole("button", { name: "Xác nhận tiền hoàn", exact: true })
          .count(),
        0,
      );
    },
  );
  const pager = await rolePage(4),
    pagination: any[] = [];
  await check(
    "R14/15 load more refreshes old pages and removes a case which moved group",
    async () => {
      for (let i = 0; i < 45; i++)
        pagination.push(await fixture({ who: 4, status: "OPEN", offset: i }));
      await pager.goto(base + "/me/refunds?tab=active");
      await poll(() => pager.locator(".customer-refund-card").count(), 20);
      await pager
        .getByRole("button", { name: "Tải thêm", exact: true })
        .click();
      await poll(() => pager.locator(".customer-refund-card").count(), 40);
      const moved = pagination[25];
      await exec("UPDATE payment_exceptions SET status='REFUNDED' WHERE id=?", [
        moved.id,
      ]);
      await pager.evaluate(() => window.dispatchEvent(new Event("focus")));
      await poll(() => pager.locator(".customer-refund-card").count(), 39);
      await pager
        .getByRole("button", { name: "Tải thêm", exact: true })
        .click();
      await poll(() => pager.locator(".customer-refund-card").count(), 44);
      assert.equal(
        await pager
          .getByRole("button", { name: "Tải thêm", exact: true })
          .count(),
        0,
      );
      await pager.evaluate(() => {
        (window as any).__refundList = document.querySelector(
          ".customer-refund-list",
        );
      });
      for (let i = 0; i < 25; i++)
        await fixture({ who: 4, status: "OPEN", offset: -100 - i });
      await pager.evaluate(() => window.dispatchEvent(new Event("focus")));
      await poll(() => pager.locator(".customer-refund-card").count(), 69);
      const ids = await pager
        .locator(".customer-refund-card")
        .evaluateAll((els: HTMLElement[]) => els.map((e) => e.dataset.request));
      assert.equal(new Set(ids).size, 69);
      assert.equal(
        await pager.evaluate(
          () =>
            (window as any).__refundList ===
            document.querySelector(".customer-refund-list"),
        ),
        true,
      );
    },
  );
  await check(
    "R13 returning through order detail preserves tab, loaded cards and scroll",
    async () => {
      const target = pager.locator(".customer-refund-card").nth(7);
      await target.scrollIntoViewIfNeeded();
      const top = await pager.evaluate(() => scrollY);
      await target.getByRole("link", { name: /Xem chi tiết/ }).click();
      await pager.waitForURL(/\/me\/refunds\/[\w-]+$/);
      await pager.getByRole("link", { name: /Xem đơn hàng/ }).click();
      await pager.waitForURL(/\/orders\/[\w-]+$/);
      await pager.goBack();
      await pager.waitForURL(/\/me\/refunds\/[\w-]+$/);
      await pager.getByRole("button", { name: "Trở về", exact: true }).click();
      await poll(() => pager.locator(".customer-refund-card").count(), 69);
      await poll(
        async () => Math.abs((await pager.evaluate(() => scrollY)) - top) < 5,
        true,
      ).catch(async (error: Error) => {
        throw new Error(
          error.message +
            " · expected scroll " +
            top +
            " · actual " +
            (await pager.evaluate(() => scrollY)),
        );
      });
      assert.equal(
        await tab(pager, "Đang xử lý").getAttribute("aria-current"),
        "page",
      );
    },
  );
  await check(
    "R17 direct link back uses case group and snapshots never expose another owner",
    async () => {
      const history = await fixture({ status: "REFUNDED" });
      await p.goto(base + "/me/refunds/" + history.id);
      await p.getByRole("button", { name: "Trở về", exact: true }).click();
      await poll(
        () => Promise.resolve(new URL(p.url()).searchParams.get("tab")),
        "history",
      );
      const other = await rolePage(3);
      await other.goto(base + "/me/refunds/" + history.id);
      await other
        .getByText("Không tìm thấy yêu cầu của bạn.", { exact: false })
        .waitFor();
      assert.equal(
        await other.getByText("74.000đ", { exact: true }).count(),
        0,
      );
      await other.close();
      const response = await fetch(base + "/api/me/refunds?ids=" + history.id, {
        headers: { cookie: actors[3].cookie },
      });
      assert.equal(response.status, 200);
      assert.equal((await response.json()).items.length, 0);
    },
  );
  await check(
    "R15 first-load failure does not impersonate an empty list and retry recovers",
    async () => {
      const other = await rolePage(3);
      await other.route("**/api/me/refunds*", async (route: any) =>
        route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ error: "QA tải danh sách thất bại" }),
        }),
      );
      await other.goto(base + "/me/refunds?tab=history");
      await other
        .getByText("QA tải danh sách thất bại", { exact: false })
        .waitFor();
      assert.equal(
        await other
          .getByText("Chưa có yêu cầu trong mục này", { exact: true })
          .count(),
        0,
      );
      await other.unroute("**/api/me/refunds*");
      await other.getByRole("button", { name: "Thử lại", exact: true }).click();
      await other
        .getByText("Chưa có yêu cầu trong mục này", { exact: true })
        .waitFor();
      await other.close();
    },
  );
  await check(
    "R02/18 responsive, long chef names, large amounts and zero eager evidence downloads",
    async () => {
      await exec("UPDATE chefs SET name=? WHERE id=?", [
        "Bếp gia đình nấu món mỗi ngày và giao trong khu vực Mỹ Đình Hà Nội",
        chefId,
      ]);
      await fixture({ status: "OPEN", amount: 99999999 });
      await p.goto(base + "/me/refunds?tab=active");
      await p.locator(".customer-refund-card").first().waitFor();
      for (const width of [320, 390, 430, 768, 1280]) {
        await p.setViewportSize({ width, height: 900 });
        await p.evaluate(() => scrollTo(0, 0));
        assert.equal(
          await p.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
          true,
        );
        await p.screenshot({ path: out + "/list-" + width + ".png" });
      }
      assert.equal(fileRequests, 0);
      await p.setViewportSize({ width: 390, height: 844 });
      await p.goto(base + "/me/refunds/" + initial[1].id);
      await p.locator(".customer-refund-summary").waitFor();
      await p.waitForFunction(
        "document.getAnimations().filter(a => a.effect?.getComputedTiming().iterations !== Infinity).every(a => a.playState !== 'running')",
      );
      await p.screenshot({ path: out + "/detail-390.png", fullPage: true });
      await p
        .getByRole("button", { name: "Thông tin yêu cầu", exact: true })
        .click();
      await p.getByText("Loại yêu cầu", { exact: true }).waitFor();
    },
  );
  await check(
    "R02 counter boundary retains exact 1001 in accessible label",
    async () => {
      const countView = await rolePage(0, 320);
      await countView.route(
        "**/api/me/refunds?tab=active",
        async (route: any) => {
          const response = await route.fetch(),
            body = await response.json();
          body.counts.active = 1001;
          await route.fulfill({ response, json: body });
        },
      );
      await countView.goto(base + "/me/refunds?tab=active");
      const active = tab(countView, "Đang xử lý");
      await poll(
        () => active.getAttribute("aria-label"),
        "Đang xử lý, 1001 yêu cầu",
      );
      assert.equal((await active.locator("b").innerText()).trim(), "99+");
      assert.equal(
        await countView.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        true,
      );
      await countView.close();
    },
  );
  await check(
    "R19 reduced motion and keyboard can use the receipt sheet",
    async () => {
      const v = await fixture();
      await p.emulateMedia({ reducedMotion: "reduce" });
      await p.goto(base + "/me/refunds/" + v.id);
      const button = p.getByRole("button", {
        name: "Xác nhận tiền hoàn",
        exact: true,
      });
      await button.focus();
      await p.keyboard.press("Enter");
      const d = p.getByRole("dialog");
      assert.equal(
        await d.evaluate((e: HTMLElement) => getComputedStyle(e).animationName),
        "none",
      );
      await d.getByLabel("Đã nhận đủ tiền", { exact: true }).focus();
      await p.keyboard.press("Space");
      await d.getByRole("button", { name: "Tiếp tục", exact: true }).click();
      await p.keyboard.press("Escape");
      await poll(() => p.locator("dialog[open]").count(), 0);
      assert.notEqual(
        await p.evaluate(() => getComputedStyle(document.body).overflow),
        "hidden",
      );
    },
  );
  await check(
    "R16/19 timeline expands without exposing internal notes and returns focus",
    async () => {
      const v = await fixture();
      for (const [i, action] of [
        "SUBMIT",
        "RECEIPT",
        "REVIEW",
        "DISPUTE",
        "DISPUTE_REVIEW",
      ].entries())
        await exec("INSERT INTO refund_case_events VALUES (?,?,?,?,?,?,?,?)", [
          randomUUID(),
          v.id,
          actors[2].user.id,
          "admin",
          action,
          JSON.stringify({ response: "FULL", note: "PRIVATE QA NOTE" }),
          randomUUID(),
          sqlDate(new Date(Date.now() + i * 1000)),
        ]);
      await p.goto(base + "/me/refunds/" + v.id);
      await poll(() => p.locator(".customer-refund-timeline li").count(), 4);
      const more = p.getByRole("button", { name: "Xem toàn bộ", exact: true });
      await more.click();
      const d = p.getByRole("dialog", {
        name: "Tiến trình yêu cầu",
        exact: true,
      });
      assert.equal(await d.locator(".customer-refund-timeline li").count(), 6);
      assert.equal(
        await p.getByText("PRIVATE QA NOTE", { exact: false }).count(),
        0,
      );
      await p.keyboard.press("Escape");
      await poll(() => p.locator("dialog[open]").count(), 0);
      assert.equal(
        await more.evaluate((el: HTMLElement) => document.activeElement === el),
        true,
      );
    },
  );
  await check(
    "R17 switching account clears cached refund cards and actions",
    async () => {
      await p.context().addCookies([
        {
          name: "tgbd_session",
          value: actors[3].cookie.split("=")[1],
          url: base,
        },
      ]);
      await p.reload();
      await p
        .getByText("Không tìm thấy yêu cầu của bạn.", { exact: false })
        .waitFor();
      assert.equal(
        await p
          .getByRole("button", { name: "Xác nhận tiền hoàn", exact: true })
          .count(),
        0,
      );
    },
  );
  assert.deepEqual(errors, []);
  await writeFile(
    out + "/results.json",
    JSON.stringify({ success: true, checks, errors, receiptPosts }, null, 2),
  );
  console.log("PASS customer refund UI browser", checks.length, "groups");
} catch (e) {
  await writeFile(out + "/failure.txt", String(e));
  for (const context of browser.contexts())
    for (const [i, p] of context.pages().entries())
      await p
        .screenshot({
          path: out + "/failure-" + context.pages().length + "-" + i + ".png",
        })
        .catch(() => {});
  throw e;
} finally {
  await browser.close();
  for (const c of cases) {
    for (const table of [
      "refund_case_events",
      "refund_case_reviews",
      "refund_receipts",
      "refund_followups",
    ])
      await exec("DELETE FROM " + table + " WHERE exception_id=?", [c.id]);
    await exec("DELETE FROM payment_request_details WHERE exception_id=?", [
      c.id,
    ]);
    await exec("DELETE FROM payment_exceptions WHERE id=?", [c.id]);
    await exec("DELETE FROM orders WHERE id=?", [c.orderId]);
  }
  for (const a of actors) {
    for (const table of ["notifications", "sessions", "realtime_outbox"])
      await exec("DELETE FROM " + table + " WHERE user_id=?", [a.user.id]);
    await exec("DELETE FROM admin_activity_alerts WHERE admin_id=?", [
      a.user.id,
    ]);
    await exec("DELETE FROM users WHERE id=?", [a.user.id]);
  }
  await exec("DELETE FROM assets WHERE id=?", [asset]);
  await exec("DELETE FROM chefs WHERE id=?", [chefId]);
  await pool().end();
}
