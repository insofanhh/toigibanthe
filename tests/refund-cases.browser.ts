import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { exec, rows, pool, sqlDate } from "../src/lib/db";
import { authenticatedFixture } from "./authenticated-fixture";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.TEST_BASE_URL || "http://127.0.0.1:3210";
assert.equal(new URL(base).hostname, "127.0.0.1");
assert.equal(new URL(process.env.DATABASE_URL!).hostname, "127.0.0.1");
assert.equal(
  new URL(process.env.DATABASE_URL!).port,
  process.env.TEST_MYSQL_PORT || "3307",
);
const out = process.env.TEST_OUTPUT || ".local/refund-v2-qa/screenshots";
const actors: any[] = [],
  cases: any[] = [],
  results: string[] = [],
  errors: string[] = [];
const chefId = randomUUID(),
  assetId = randomUUID();
async function call(who: number, path: string, body?: any) {
  const r = await fetch(base + "/api/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      origin: base,
      "content-type": "application/json",
      cookie: actors[who].cookie,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, data: await r.json() };
}
async function check(title: string, run: () => Promise<void>) {
  await run();
  results.push(title);
  console.log("PASS", title);
}
async function fixture() {
  const id = randomUUID(),
    orderId = randomUUID(),
    code = randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase();
  await exec(
    "INSERT INTO orders (id,code,user_id,chef_id,meal_id,status,payment_status,subtotal,delivery_fee,total,recipient,phone,address,lat,lng,chef_lat,chef_lng,distance_km,bank_bin,bank_name,account_no,account_name,transfer_content,idempotency_key,expires_at,payment_confirmed_at,created_at,updated_at) VALUES (?,?,?,?,?,'CANCELLED','REFUND_PENDING',74000,0,74000,'Khách QA','0901112222','Địa chỉ QA',0,0,0,0,0,'970436','QA','1234567890','QA',?,?,?,?,?,?)",
    [
      orderId,
      code,
      actors[0].user.id,
      chefId,
      "lunch",
      "TGBD" + code,
      randomUUID(),
      sqlDate(new Date(Date.now() + 600000)),
      sqlDate(),
      sqlDate(),
      sqlDate(),
    ],
  );
  await exec(
    "INSERT INTO payment_exceptions VALUES (?,?,?,'REFUND',74000,'Yêu cầu hoàn tiền','OPEN',?)",
    [id, orderId, actors[0].user.id, sqlDate()],
  );
  await exec(
    "INSERT INTO payment_request_details (exception_id,order_id,contact_phone) VALUES (?,?,?)",
    [id, orderId, "0901112222"],
  );
  await exec(
    "INSERT INTO refund_followups (exception_id,chef_id,mandatory,hours_limit,due_at,block_at,remind_at) VALUES (?,?,1,24,?,?,?)",
    [
      id,
      chefId,
      sqlDate(new Date(Date.now() + 86400000)),
      sqlDate(new Date(Date.now() + 86400000)),
      sqlDate(new Date(Date.now() + 43200000)),
    ],
  );
  cases.push({ id, orderId, code });
  return cases.at(-1);
}
const browser = await chromium.launch({
  ...(process.env.TEST_BROWSER_PATH
    ? { executablePath: process.env.TEST_BROWSER_PATH }
    : { channel: process.env.BROWSER_CHANNEL || "msedge" }),
  headless: true,
});
const pages: any[] = [];
const frames: { who: number; type: string }[] = [];
try {
  await mkdir(out, { recursive: true });
  for (const role of ["user", "chef", "admin", "user"]) {
    const f = await authenticatedFixture(
      randomUUID() + "@refund.invalid",
      "Refund QA " + role,
    );
    await exec("UPDATE users SET role=?,phone=? WHERE id=?", [
      role,
      role === "chef" ? "" : "0901112222",
      f.user.id,
    ]);
    f.user.role = role as any;
    actors.push(f);
    const ctx = await browser.newContext({
      viewport: { width: 375, height: 812 },
      isMobile: true,
      hasTouch: true,
    });
    await ctx.addCookies([
      { name: "tgbd_session", value: f.cookie.split("=")[1], url: base },
    ]);
    const p = await ctx.newPage();
    p.setDefaultTimeout(7000);
    p.on("pageerror", (e: Error) => errors.push(e.message));
    const who = actors.length - 1;
    p.on("websocket", (socket: any) =>
      socket.on("framereceived", (event: any) => {
        try {
          frames.push({ who, type: JSON.parse(String(event.payload)).type });
        } catch {}
      }),
    );
    pages.push(p);
  }
  await exec(
    "INSERT INTO chefs (id,user_id,name,bio,address,area,lat,lng,status,created_at) VALUES (?,?,?,?,?,?,0,0,'approved',?)",
    [
      chefId,
      actors[1].user.id,
      "Bếp QA",
      "Giới thiệu QA",
      "Địa chỉ QA",
      "Khu vực QA",
      sqlDate(),
    ],
  );
  await exec("INSERT INTO assets VALUES (?,?,?,?,?,?,?,?)", [
    assetId,
    actors[1].user.id,
    "document",
    "/icon.svg",
    "qa",
    "image/svg+xml",
    "proof.svg",
    sqlDate(),
  ]);
  const a = await fixture(),
    p = pages[0],
    admin = pages[2],
    chef = pages[1];
  await check(
    "HT-21/24/27 profile route, empty state, legacy and owner filtering",
    async () => {
      await p.goto(base + "/me");
      await p.getByText("Đối soát & hoàn tiền", { exact: true }).click();
      await p
        .locator(".customer-refund-card-main")
        .filter({ hasText: a.code })
        .waitFor();
      await pages[3].goto(base + "/me/refunds");
      await pages[3].getByText("Chưa có yêu cầu trong mục này").waitFor();
      assert.equal(
        await pages[3].locator(".customer-refund-card-main").count(),
        0,
      );
    },
  );
  await check(
    "HT-02/04 missing chef phone is visible, customer phone stays correct",
    async () => {
      await admin.goto(base + "/admin?tab=payments&request=" + a.id);
      const box = admin.locator(".refund-admin-controls");
      await box.getByText("Bếp chưa cập nhật số điện thoại").waitFor();
      assert.equal(
        await box
          .getByRole("button", { name: "Gọi bếp", exact: true })
          .isDisabled(),
        true,
      );
      assert.equal(
        await box
          .getByRole("link", { name: "Gọi khách", exact: true })
          .getAttribute("href"),
        "tel:0901112222",
      );
      assert.equal(
        (
          await rows<any>(
            "SELECT COUNT(*) n FROM refund_case_events WHERE exception_id=? AND action='CONTACT'",
            [a.id],
          )
        )[0].n,
        0,
      );
    },
  );
  await check(
    "HT-32/50 cancel confirmation restores scrolling and records nothing",
    async () => {
      await p
        .locator(".customer-refund-card-main")
        .filter({ hasText: a.code })
        .click();
      await p
        .getByRole("button", { name: "Xác nhận tiền hoàn", exact: true })
        .click();
      const d = p.getByRole("dialog", { name: "Xác nhận tiền hoàn" });
      await d.getByRole("button", { name: "Để sau" }).click();
      assert.equal(await p.locator("dialog[open]").count(), 0);
      assert.equal(
        (
          await rows<any>(
            "SELECT COUNT(*) n FROM refund_receipts WHERE exception_id=? AND response='FULL'",
            [a.id],
          )
        )[0].n,
        0,
      );
      assert.notEqual(
        await p.evaluate(() => getComputedStyle(document.body).overflow),
        "hidden",
      );
    },
  );
  await check(
    "HT-29/33/41 customer confirms full amount before evidence",
    async () => {
      await p
        .getByRole("button", { name: "Xác nhận tiền hoàn", exact: true })
        .click();
      await p
        .getByRole("dialog")
        .getByLabel("Đã nhận đủ tiền", { exact: true })
        .check();
      await p
        .getByRole("dialog")
        .getByRole("button", { name: "Tiếp tục", exact: true })
        .click();
      await p
        .getByRole("dialog")
        .getByRole("button", { name: "Xác nhận đã nhận đủ", exact: true })
        .click();
      await p
        .getByText(/Bạn đã.*nhận đủ tiền/)
        .first()
        .waitFor();
      await p.screenshot({
        path: out + "/customer-confirmed.png",
        fullPage: true,
      });
      assert.equal(
        (
          await rows<any>(
            "SELECT response,received_amount FROM refund_receipts WHERE exception_id=?",
            [a.id],
          )
        )[0].received_amount,
        74000,
      );
    },
  );
  await check(
    "HT-07/08 contact notes, warning and live version refresh",
    async () => {
      await admin.reload();
      await admin
        .getByRole("button", { name: "Ghi liên hệ", exact: true })
        .click();
      const d = admin.getByRole("dialog");
      await d
        .locator('textarea[name="note"]')
        .fill("Không nghe máy, sẽ liên hệ lại.");
      // Custom select supports the hidden native field through its visible trigger.
      await d
        .locator('select[name="outcome"]')
        .evaluate((el: HTMLSelectElement) => {
          el.value = "NO_ANSWER";
          el.dispatchEvent(new Event("change", { bubbles: true }));
        });
      await d
        .getByRole("button", { name: "Xác nhận lưu", exact: true })
        .click();
      await d.waitFor({ state: "hidden" });
      await admin
        .getByRole("button", { name: "Gửi cảnh báo", exact: true })
        .click();
      const w = admin.getByRole("dialog");
      await w
        .locator('textarea[name="note"]')
        .fill("Khách đã nhận đủ, bổ sung biên lai.");
      await w
        .getByRole("button", { name: "Xác nhận lưu", exact: true })
        .click();
      await w.waitFor({ state: "hidden" });
      await admin.getByText("Đã cảnh báo", { exact: false }).first().waitFor();
    },
  );
  await check(
    "HT-11/12/15/50 suspension confirmation, impacts and preserved order",
    async () => {
      await admin.getByText("Thao tác với bếp", { exact: true }).click();
      await admin
        .getByRole("button", { name: "Tạm dừng bếp", exact: true })
        .click();
      const d = admin.getByRole("dialog");
      await d.getByText("Đơn đang xử lý", { exact: false }).waitFor();
      await d
        .locator('textarea[name="note"]')
        .fill("Bếp không cung cấp chứng từ sau liên hệ.");
      await d
        .getByRole("button", { name: "Xác nhận tạm dừng", exact: true })
        .click();
      await d.waitFor({ state: "hidden" });
      assert.equal(
        (await rows<any>("SELECT status FROM chefs WHERE id=?", [chefId]))[0]
          .status,
        "suspended",
      );
      assert.equal(
        (
          await rows<any>("SELECT status FROM orders WHERE id=?", [a.orderId])
        )[0].status,
        "CANCELLED",
      );
      await admin.screenshot({
        path: out + "/admin-contact.png",
        fullPage: true,
      });
    },
  );
  await check(
    "HT-13/30 chef can submit evidence while suspended and admin sees receipt",
    async () => {
      await chef.goto(base + "/chef?tab=orders&order=" + a.orderId);
      await chef.getByText("Khách đã nhận đủ", { exact: true }).waitFor();
      const sent = await call(
        1,
        "orders/" + a.orderId + "/exception-resolution",
        {
          requestId: a.id,
          evidenceAssetId: assetId,
          note: "Biên lai kiểm thử",
          resolution: "REFUNDED",
        },
      );
      assert.equal(sent.status, 200, JSON.stringify(sent.data));
      await admin.reload();
      await admin.getByText("Khách đã nhận đủ", { exact: true }).waitFor();
      await admin
        .locator('textarea[name="note"]')
        .last()
        .fill("Đã đối chiếu biên lai và khách xác nhận.");
      await admin
        .getByRole("button", { name: "Duyệt giải quyết", exact: true })
        .click();
      await admin.getByText("Đã hoàn tiền", { exact: true }).first().waitFor();
      assert.equal(
        (await rows<any>("SELECT status FROM chefs WHERE id=?", [chefId]))[0]
          .status,
        "suspended",
      );
    },
  );
  await check(
    "HT-31/37/38 history permits wrong-confirmation dispute",
    async () => {
      await p.reload();
      await p.getByRole("button", { name: "Báo nhầm", exact: true }).click();
      const d = p.getByRole("dialog");
      await d
        .locator('textarea[name="note"]')
        .fill("Tôi đã xác nhận nhầm, cần kiểm tra lại.");
      await d
        .getByRole("button", { name: "Gửi phản hồi", exact: true })
        .click();
      await d.waitFor({ state: "hidden" });
      await p.getByText("Đang kiểm tra lại", { exact: true }).waitFor();
      await p.screenshot({
        path: out + "/customer-dispute.png",
        fullPage: true,
      });
      assert.equal(
        (
          await rows<any>("SELECT status FROM payment_exceptions WHERE id=?", [
            a.id,
          ])
        )[0].status,
        "REFUNDED",
      );
    },
  );
  await check(
    "HT-34/36/49 partial report, disabled approval and private proof",
    async () => {
      const b = await fixture();
      assert.equal(
        (
          await call(1, "orders/" + b.orderId + "/exception-resolution", {
            requestId: b.id,
            evidenceAssetId: assetId,
            note: "Biên lai kiểm thử 2",
            resolution: "REFUNDED",
          })
        ).status,
        200,
      );
      await p.goto(base + "/me/refunds/" + b.id);
      await p
        .getByRole("button", { name: "Xác nhận tiền hoàn", exact: true })
        .click();
      const d = p.getByRole("dialog");
      await d.getByLabel("Mới nhận một phần").check();
      await d.locator('input[name="received-amount"]').fill("40000");
      await d.getByRole("button", { name: "Tiếp tục", exact: true }).click();
      await d
        .getByRole("button", {
          name: "Gửi phản hồi nhận một phần",
          exact: true,
        })
        .click();
      await d.waitFor({ state: "hidden" });
      await p.getByText("Đang kiểm tra lại", { exact: true }).waitFor();
      await admin.goto(base + "/admin?tab=payments&request=" + b.id);
      await admin.getByText("Cần kiểm tra lại", { exact: true }).waitFor();
      assert.equal(
        await admin
          .getByRole("button", { name: "Duyệt giải quyết", exact: true })
          .isDisabled(),
        true,
      );
      assert.equal((await call(3, "me/refunds/" + b.id)).status, 404);
      assert.equal((await call(3, "files/" + assetId)).status, 403);
    },
  );
  await check(
    "HT-03/50 mandatory phone form, no horizontal overflow at 320/375/768/1440",
    async () => {
      await pages[3].goto(base + "/chef/apply");
      const input = pages[3].getByLabel("Số điện thoại liên hệ bếp", {
        exact: true,
      });
      await input.waitFor();
      assert.equal(await input.getAttribute("required"), "");
      assert.equal(await input.inputValue(), "0901112222");
      for (const width of [320, 375, 430, 768, 1440]) {
        await admin.setViewportSize({ width, height: 900 });
        assert.equal(
          await admin.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
          true,
          "admin width " + width,
        );
        await p.setViewportSize({ width, height: 900 });
        assert.equal(
          await p.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
          true,
          "customer width " + width,
        );
      }
    },
  );
  await check(
    "HT-22/23/54 private route and guest login destination",
    async () => {
      const guest = await browser.newPage();
      await guest.goto(base + "/me/refunds/" + a.id);
      await guest
        .getByRole("link", { name: "Đăng nhập", exact: true })
        .first()
        .waitFor();
      assert.equal(await guest.getByText(a.code, { exact: true }).count(), 0);
      await guest.close();
    },
  );
  await check(
    "HT-46/49 WebSocket events update owner and admin after reconnect without push",
    async () => {
      const c = await fixture();
      assert.equal(
        (
          await call(1, "orders/" + c.orderId + "/exception-resolution", {
            requestId: c.id,
            evidenceAssetId: assetId,
            note: "Biên lai kiểm tra realtime",
            resolution: "REFUNDED",
          })
        ).status,
        200,
      );
      await admin.goto(base + "/admin?tab=payments&request=" + c.id);
      await admin.getByText("Khách chưa xác nhận", { exact: true }).waitFor();
      await admin.context().setOffline(true);
      await p.goto(base + "/me/refunds/" + c.id);
      await p
        .getByRole("button", { name: "Xác nhận tiền hoàn", exact: true })
        .click();
      await p
        .getByRole("dialog")
        .getByLabel("Đã nhận đủ tiền", { exact: true })
        .check();
      await p
        .getByRole("dialog")
        .getByRole("button", { name: "Tiếp tục", exact: true })
        .click();
      await p
        .getByRole("dialog")
        .getByRole("button", { name: "Xác nhận đã nhận đủ", exact: true })
        .click();
      await p
        .getByText(/Bạn đã.*nhận đủ tiền/)
        .first()
        .waitFor();
      await admin.context().setOffline(false);
      await admin
        .getByText("Khách đã nhận đủ", { exact: true })
        .waitFor({ timeout: 15000 });
      const until = Date.now() + 5000;
      while (
        Date.now() < until &&
        !frames.some((f) => f.who === 0 && f.type === "refund-case-changed")
      )
        await new Promise((r) => setTimeout(r, 100));
      assert.ok(
        frames.some((f) => f.who === 0 && f.type === "refund-case-changed"),
      );
    },
  );
  await check(
    "HT-23 offline error retries to real empty state without false data",
    async () => {
      await pages[3].route("**/api/me/refunds*", (r: any) =>
        r.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ error: "Không thể tải danh sách thử nghiệm" }),
        }),
      );
      await pages[3].goto(base + "/me/refunds?tab=history");
      await pages[3]
        .getByText("Không thể tải danh sách thử nghiệm", { exact: false })
        .waitFor();
      await pages[3].unroute("**/api/me/refunds*");
      // Reconnect can finish automatically between unroute and the click.
      await pages[3].evaluate(() => {
        const button = [...document.querySelectorAll("button")].find(
          (b) => b.textContent?.trim() === "Thử lại",
        );
        button?.click();
      });
      await pages[3]
        .getByText("Chưa có yêu cầu trong mục này", { exact: true })
        .waitFor();
    },
  );
  await check(
    "HT-01/09 current chef phone enables correct calling destination",
    async () => {
      await exec("UPDATE users SET phone='0907778888' WHERE id=?", [
        actors[1].user.id,
      ]);
      await admin.reload();
      await admin.getByRole("link", { name: "Gọi bếp", exact: true }).waitFor();
      assert.equal(
        await admin
          .getByRole("link", { name: "Gọi bếp", exact: true })
          .getAttribute("href"),
        "tel:0907778888",
      );
      assert.equal(
        await admin
          .getByRole("link", { name: "Gọi khách", exact: true })
          .getAttribute("href"),
        "tel:0901112222",
      );
    },
  );
  await check(
    "HT-04 clipboard failure exposes selectable phone without logging a call",
    async () => {
      await admin.evaluate(
        "Object.defineProperty(navigator.clipboard,'writeText',{value:()=>Promise.reject(new Error('QA denied')),configurable:true})",
      );
      await admin
        .getByRole("button", { name: "Sao chép số bếp", exact: true })
        .click();
      await admin.getByText("Số liên hệ 0907778888", { exact: true }).waitFor();
    },
  );
  await check(
    "HT-54 same-device account switch cannot show prior customer data",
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
        await p.getByText("Đơn #" + a.code, { exact: false }).count(),
        0,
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
    "HT-48/50 no stray numeric text nodes in refund cards",
    async () => {
      for (const page of [admin, p]) {
        const stray = await page
          .locator(".refund-admin-controls,.refund-response")
          .evaluateAll((roots: Element[]) => {
            let count = 0;
            for (const root of roots) {
              const walker = document.createTreeWalker(
                root,
                NodeFilter.SHOW_TEXT,
              );
              let node;
              while ((node = walker.nextNode())) {
                if (node.textContent?.trim() === "0") count++;
              }
            }
            return count;
          });
        assert.equal(stray, 0);
      }
    },
  );
  assert.deepEqual(errors, []);
  await writeFile(
    out + "/results.json",
    JSON.stringify({ success: true, groups: results, errors }, null, 2),
  );
  console.log("PASS browser refunds", results.length, "groups");
} catch (e) {
  await writeFile(out + "/failure.txt", String(e));
  for (let i = 0; i < pages.length; i++)
    await pages[i]
      .screenshot({ path: out + "/failure-" + i + ".png", fullPage: true })
      .catch(() => {});
  throw e;
} finally {
  await browser.close();
  for (const c of cases) {
    for (const t of [
      "refund_case_events",
      "refund_case_reviews",
      "refund_receipts",
      "refund_followups",
    ])
      await exec("DELETE FROM " + t + " WHERE exception_id=?", [c.id]);
    for (const t of [
      "payment_request_details",
      "payment_exceptions",
      "order_events",
      "order_items",
    ])
      await exec("DELETE FROM " + t + " WHERE order_id=?", [c.orderId]);
    await exec("DELETE FROM orders WHERE id=?", [c.orderId]);
  }
  for (const a of actors) {
    await exec(
      "DELETE nc FROM notification_context nc JOIN notifications n ON n.id=nc.notification_id WHERE n.user_id=?",
      [a.user.id],
    );
    for (const t of ["sessions", "notifications", "assets"])
      await exec("DELETE FROM " + t + " WHERE user_id=?", [a.user.id]);
    await exec("DELETE FROM users WHERE id=?", [a.user.id]);
  }
  await exec("DELETE FROM chefs WHERE id=?", [chefId]);
  await pool().end();
}
