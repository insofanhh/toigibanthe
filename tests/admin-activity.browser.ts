import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { mkdir, writeFile } from "node:fs/promises";
import { exec, rows, pool, sqlDate, transaction } from "../src/lib/db";
import { authenticatedFixture } from "./authenticated-fixture";
import {
  activityChanged,
  activityAlerts,
  seeActivity,
  ensureActivitySchema,
} from "../src/lib/admin-activity-alerts";
import { submitPaymentRequest } from "../src/lib/payment-requests";
import {
  registrationCreated,
  ensureRegistrationAlertSchema,
} from "../src/lib/admin-registration-alerts";
import {
  chefApplicationCreated,
  ensureChefApplicationAlertSchema,
} from "../src/lib/admin-chef-application-alerts";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.TEST_BASE_URL || "http://127.0.0.1:3210",
  out = ".local/admin-activity-qa/screenshots";
assert.equal(new URL(process.env.DATABASE_URL!).hostname, "127.0.0.1");
assert.equal(
  new URL(process.env.DATABASE_URL!).port,
  process.env.TEST_MYSQL_PORT || "3307",
);
assert.equal(new URL(base).hostname, "127.0.0.1");
const browser = await chromium.launch({
  ...(process.env.TEST_BROWSER_PATH
    ? { executablePath: process.env.TEST_BROWSER_PATH }
    : { channel: process.env.BROWSER_CHANNEL || "msedge" }),
  headless: true,
});
const actors: any[] = [],
  orders: string[] = [],
  cases: string[] = [],
  errors: string[] = [],
  checks: string[] = [],
  frames: string[] = [];
let chefId = randomUUID();
async function check(title: string, run: () => Promise<void>) {
  await run();
  checks.push(title);
  console.log("PASS", checks.length, title);
}
async function poll(
  run: () => Promise<unknown>,
  expected: unknown,
  timeout = 15000,
) {
  const end = Date.now() + timeout;
  let value;
  do {
    value = await run();
    if (JSON.stringify(value) === JSON.stringify(expected)) return;
    await new Promise((r) => setTimeout(r, 150));
  } while (Date.now() < end);
  assert.deepEqual(value, expected);
}
async function seed(notify = true) {
  const id = randomUUID(),
    code = randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase();
  orders.push(id);
  await transaction(async (db) => {
    await exec(
      "INSERT INTO orders SET ?",
      [
        {
          id,
          code,
          user_id: actors[2].user.id,
          chef_id: chefId,
          meal_id: "lunch",
          status: "DELIVERED",
          payment_status: "PAID_AUTO",
          subtotal: 69000,
          total: 69000,
          delivery_fee: 0,
          recipient: "Khách QA",
          phone: "0901234567",
          address: "QA",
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
          created_at: sqlDate(),
          updated_at: sqlDate(),
        },
      ],
      db,
    );
    if (notify) await activityChanged(db, "orders", id, "PLACED");
  });
  return id;
}
async function payment() {
  const oid = await seed(false);
  await submitPaymentRequest(actors[2].user, oid, {
    kind: "REFUND",
    amount: 69000,
    note: "QA yêu cầu hoàn tiền",
    phone: "0901234567",
  });
  const id = (
    await rows<any>("SELECT id FROM payment_exceptions WHERE order_id=?", [oid])
  )[0].id;
  cases.push(id);
  return id;
}
async function clear(kind: "orders" | "payments", who = 0) {
  let data = await activityAlerts(actors[who].user);
  while (data[kind].count)
    data = await seeActivity(actors[who].user, {
      kind,
      items: data[kind].items,
    });
}
function nav(page: any, kind: string) {
  return page.locator(".admin-navigation button").filter({
    has: page.locator("span", { hasText: new RegExp("^" + kind + "$") }),
  });
}
async function badge(page: any, label: string) {
  return (
    await nav(page, label)
      .locator(".admin-registration-badge")
      .allTextContents()
  )
    .join("")
    .replace(/\s/g, "");
}
try {
  await mkdir(out, { recursive: true });
  await ensureActivitySchema();
  await ensureRegistrationAlertSchema();
  await ensureChefApplicationAlertSchema();
  for (const role of ["admin", "admin", "user", "chef"]) {
    const f = await authenticatedFixture(
      randomUUID() + "@activity.invalid",
      "QA " + role,
    );
    await exec("UPDATE users SET role=?,phone='0901234567' WHERE id=?", [
      role,
      f.user.id,
    ]);
    f.user.role = role as any;
    actors.push(f);
  }
  await exec("INSERT INTO chefs SET ?", [
    {
      id: chefId,
      user_id: actors[3].user.id,
      name: "Bếp Activity QA",
      bio: "QA",
      address: "QA",
      area: "QA",
      lat: 0,
      lng: 0,
      status: "approved",
      created_at: sqlDate(),
    },
  ]);
  const context = async (who: number, width: number) => {
    const c = await browser.newContext({ viewport: { width, height: 860 } });
    await c.addCookies([
      {
        name: "tgbd_session",
        value: actors[who].cookie.split("=")[1],
        url: base,
      },
    ]);
    return c;
  };
  const ca = await context(0, 1280),
    cb = await context(1, 1280),
    p = await ca.newPage(),
    p2 = await ca.newPage(),
    b = await cb.newPage();
  for (const page of [p, p2, b]) {
    page.setDefaultTimeout(15000);
    page.on("pageerror", (e: Error) => errors.push(e.message));
    page.on("websocket", (s: any) =>
      s.on("framereceived", (e: any) => {
        try {
          const d = JSON.parse(String(e.payload));
          if (d.type === "admin-activity") frames.push(d.kind);
        } catch {}
      }),
    );
  }
  await Promise.all(
    [p, p2, b].map((x) =>
      x.goto(base + "/admin", { waitUntil: "domcontentloaded" }),
    ),
  );
  await Promise.all(
    [p, p2, b].map((x) => x.locator(".admin-navigation").waitFor()),
  );
  await poll(
    () => p.evaluate(() => window.__tgbdAdminSocketConnected),
    true,
    20000,
  );
  await p
    .waitForResponse(
      (r: any) =>
        r.url().includes("/api/admin/activity-alerts") && r.status() === 200,
    )
    .catch(() => {});
  await check(
    "B02/09/13 realtime badge and grouped toast on dashboard",
    async () => {
      await p.evaluate(() => {
        (window as any).__activityNav =
          document.querySelector(".admin-navigation");
      });
      await seed();
      await seed();
      await seed();
      await poll(() => badge(p, "Đơn hàng"), "+3đơn");
      await poll(() => badge(b, "Đơn hàng"), "+3đơn");
      await p
        .locator(".toast")
        .filter({ hasText: "Có 3 đơn hàng mới" })
        .waitFor();
      assert.ok(frames.includes("orders"));
      assert.equal(
        await p.evaluate(
          () =>
            (window as any).__activityNav ===
            document.querySelector(".admin-navigation"),
        ),
        true,
      );
    },
  );
  await check(
    "B09/10 open orders reads only A and syncs A's second window",
    async () => {
      await nav(p, "Đơn hàng").click();
      await poll(
        async () => (await activityAlerts(actors[0].user)).orders.count,
        0,
        30000,
      );
      await poll(() => badge(p2, "Đơn hàng"), "");
      assert.equal((await activityAlerts(actors[1].user)).orders.count, 3);
    },
  );
  const one = await payment(),
    two = await payment();
  await check(
    "B12 filtered refund detail reads only the visible case",
    async () => {
      await poll(() => badge(p, "Đối soát"), "+2hồsơ");
      await p.goto(base + "/admin?tab=payments&request=" + one, {
        waitUntil: "domcontentloaded",
      });
      await poll(
        async () => (await activityAlerts(actors[0].user)).payments.count,
        1,
        30000,
      );
      assert.equal((await activityAlerts(actors[1].user)).payments.count, 2);
      await poll(() => badge(p, "Đối soát"), "+1hồsơ");
    },
  );
  await check(
    "B20 live update preserves admin contact note and modal",
    async () => {
      await p.getByRole("button", { name: "Ghi liên hệ", exact: true }).click();
      await p.locator('textarea[name="note"]').fill("Đang nhập ghi chú QA");
      await transaction((db) =>
        activityChanged(db, "payments", one, "browser-proof"),
      );
      await poll(async () => {
        const x = await activityAlerts(actors[0].user);
        return x.payments.count;
      }, 1);
      await poll(async () => {
        const [row] = await rows<any>(
          "SELECT seen_at FROM admin_activity_alerts WHERE admin_id=? AND entity_id=?",
          [actors[0].user.id, one],
        );
        return !!row.seen_at;
      }, true);
      assert.equal(
        await p.locator('textarea[name="note"]').inputValue(),
        "Đang nhập ghi chú QA",
      );
      await p.getByRole("button", { name: "Để sau", exact: true }).click();
    },
  );
  await check(
    "B14 failed read restores badge and explicit retry succeeds",
    async () => {
      await p.goto(base + "/admin", { waitUntil: "domcontentloaded" });
      let failures = 0;
      await p.route("**/api/admin/activity-alerts", async (route: any) => {
        if (route.request().method() === "POST") {
          failures++;
          await route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({ error: "QA lưu thất bại" }),
          });
        } else await route.continue();
      });
      await nav(p, "Đối soát").click();
      await p.getByText("QA lưu thất bại", { exact: false }).waitFor();
      assert.equal((await activityAlerts(actors[0].user)).payments.count, 1);
      await poll(() => badge(p, "Đối soát"), "+1hồsơ");
      await new Promise((r) => setTimeout(r, 1500));
      assert.equal(failures, 1);
      await p.unroute("**/api/admin/activity-alerts");
      await p
        .getByRole("button", { name: "Thử lại", exact: true })
        .first()
        .click();
      await poll(
        async () => (await activityAlerts(actors[0].user)).payments.count,
        0,
      );
    },
  );
  await check(
    "B13 hidden browser tab does not mark a loaded list as read",
    async () => {
      await nav(p, "Tổng quan").click();
      await payment();
      await poll(() => badge(p, "Đối soát"), "+1hồsơ");
      await p.evaluate(
        "Object.defineProperty(document, 'hidden', {configurable:true, get:function(){return true}})",
      );
      await nav(p, "Đối soát").click();
      await p.getByText("Lọc đối soát", { exact: true }).waitFor();
      await new Promise((r) => setTimeout(r, 1000));
      assert.equal((await activityAlerts(actors[0].user)).payments.count, 1);
      await p.evaluate(() => {
        delete (document as any).hidden;
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await poll(
        async () => (await activityAlerts(actors[0].user)).payments.count,
        0,
      );
    },
  );
  await check(
    "B11/21 newer case remains visible during an older pending read",
    async () => {
      await nav(p, "Tổng quan").click();
      const id = await payment();
      await poll(() => badge(p, "Đối soát"), "+1hồsơ");
      let held: any;
      await p.route("**/api/admin/activity-alerts", async (route: any) => {
        if (route.request().method() === "POST" && !held) held = route;
        else await route.continue();
      });
      await p.goto(base + "/admin?tab=payments&request=" + id, {
        waitUntil: "domcontentloaded",
      });
      await poll(async () => !!held, true);
      await transaction((db) =>
        activityChanged(db, "payments", id, "race-while-reading"),
      );
      await poll(() => badge(p, "Đối soát"), "+1hồsơ");
      await nav(p, "Tổng quan").click();
      await held.continue();
      await p.unroute("**/api/admin/activity-alerts");
      await poll(
        async () => (await activityAlerts(actors[0].user)).payments.count,
        1,
      );
      await poll(() => badge(p, "Đối soát"), "+1hồsơ");
      await nav(p, "Đối soát").click();
      await poll(
        async () => (await activityAlerts(actors[0].user)).payments.count,
        0,
      );
    },
  );
  await check("B13 polling recovers while WebSocket unavailable", async () => {
    await p.routeWebSocket("**", (socket: any) => socket.close());
    await p.goto(base + "/admin", { waitUntil: "domcontentloaded" });
    await p.locator(".admin-navigation").waitFor();
    const start = Date.now();
    await seed();
    await poll(() => badge(p, "Đơn hàng"), "+1đơn", 10000);
    assert.ok(Date.now() - start < 10000);
  });
  await check("B17 unauthorized and cross-owner read requests", async () => {
    const guest = await fetch(base + "/api/admin/activity-alerts");
    assert.equal(guest.status, 401);
    const forbidden = await fetch(base + "/api/admin/activity-alerts", {
      headers: { cookie: actors[2].cookie },
    });
    assert.equal(forbidden.status, 403);
    const foreign = (await activityAlerts(actors[1].user)).orders.items;
    const res = await p.request.post(base + "/api/admin/activity-alerts", {
      headers: { origin: base },
      data: {
        kind: "orders",
        items: foreign.map(({ id, revision }: any) => ({ id, revision })),
      },
    });
    assert.equal(res.status(), 200);
    assert.equal((await activityAlerts(actors[1].user)).orders.count, 4);
  });
  await check(
    "B19 mobile, tablet, collapsed desktop and all four independent badges",
    async () => {
      await exec("UPDATE chefs SET status='pending' WHERE id=?", [chefId]);
      await transaction(async (db) => {
        await registrationCreated(db, actors[2].user.id);
        await chefApplicationCreated(db, chefId, "Bếp Activity QA");
      });
      await payment();
      await nav(p, "Tổng quan").click();
      await poll(() => badge(p, "Users"), "+1user");
      await poll(() => badge(p, "Chefs"), "+1yêucầu");
      await poll(() => badge(p, "Đối soát"), "+1hồsơ");
      for (const width of [320, 390, 768, 1280]) {
        await p.setViewportSize({ width, height: 860 });
        await p.screenshot({ path: out + "/" + width + ".png" });
        assert.equal(
          await p.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
          true,
        );
        if (width === 390) {
          await nav(p, "Đối soát").evaluate((e: HTMLElement) =>
            e.scrollIntoView({ inline: "nearest", block: "nearest" }),
          );
          await p.screenshot({ path: out + "/mobile-badges.png" });
        }
      }
      await p
        .getByRole("button", { name: "Thu gọn menu quản trị", exact: true })
        .click();
      assert.equal(
        await p.locator(".admin-layout").getAttribute("data-collapsed"),
        "true",
      );
      await p.screenshot({ path: out + "/collapsed.png" });
      assert.equal(
        (await nav(p, "Đơn hàng").getAttribute("aria-label"))?.includes(
          "1 đơn mới",
        ),
        true,
      );
    },
  );
  await check("B18 99+ shows precise accessible count", async () => {
    await transaction(async (db) => {
      for (let i = 0; i < 100; i++)
        await activityChanged(db, "orders", randomUUID(), "PLACED");
    });
    await poll(() => badge(p, "Đơn hàng"), "99+đơn");
    assert.equal(
      await nav(p, "Đơn hàng").getAttribute("aria-label"),
      "Đơn hàng, 101 đơn mới",
    );
  });
  await check(
    "B17 switching admin discards the previous account's badge counts",
    async () => {
      const count = (await activityAlerts(actors[1].user)).orders.count;
      await ca.clearCookies();
      await ca.addCookies([
        {
          name: "tgbd_session",
          value: actors[1].cookie.split("=")[1],
          url: base,
        },
      ]);
      await p.goto(base + "/admin", { waitUntil: "domcontentloaded" });
      await poll(
        () => nav(p, "Đơn hàng").getAttribute("aria-label"),
        `Đơn hàng, ${count} đơn mới`,
      );
    },
  );
  assert.deepEqual(errors, []);
  await writeFile(
    out + "/results.json",
    JSON.stringify({ checks, errors, frames: frames.length }, null, 2),
  );
  console.log("PASS admin activity browser", checks.length, "groups");
} finally {
  await browser.close();
  if (actors.length) {
    const users = actors.map((a) => a.user.id);
    for (const table of [
      "admin_activity_alerts",
      "admin_registration_alerts",
      "admin_chef_application_alerts",
    ])
      await exec("DELETE FROM " + table + " WHERE admin_id IN (?)", [users]);
    await exec("DELETE FROM notifications WHERE user_id IN (?)", [users]);
    await exec("DELETE FROM realtime_outbox WHERE user_id IN (?)", [users]);
    await exec("DELETE FROM sessions WHERE user_id IN (?)", [users]);
    await exec("DELETE FROM users WHERE id IN (?)", [users]);
  }
  if (orders.length) {
    await exec("DELETE FROM payment_request_details WHERE order_id IN (?)", [
      orders,
    ]);
    await exec("DELETE FROM payment_exceptions WHERE order_id IN (?)", [
      orders,
    ]);
    await exec("DELETE FROM orders WHERE id IN (?)", [orders]);
  }
  await exec("DELETE FROM chefs WHERE id=?", [chefId]);
  await pool().end();
}
