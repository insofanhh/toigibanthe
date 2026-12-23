import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import mysql from "mysql2/promise";
import { exec, rows, pool, sqlDate, transaction } from "../src/lib/db";
import type { Actor } from "../src/lib/domain";
import { serviceDate } from "../src/lib/domain";
import {
  activityAlerts,
  seeActivity,
  withActivitySnapshot,
  activityChanged,
  closeActivity,
  ensureActivitySchema,
} from "../src/lib/admin-activity-alerts";
import { createOrder, getOrder, transition } from "../src/lib/orders";
import {
  ensurePaymentRequestSchema,
  createCancellationRefundRequest,
} from "../src/lib/payment-request-store";
import {
  submitPaymentRequest,
  submitPaymentResolution,
  reviewPaymentException,
  listPaymentRequests,
} from "../src/lib/payment-requests";
import {
  refundReceipt,
  refundDispute,
  refundAdminAction,
  processRefundContactReminders,
} from "../src/lib/refund-cases";
import {
  requestRefundHelp,
  processRefundReminders,
} from "../src/lib/refund-reminders";
import { receiveSePay } from "../src/lib/sepay-webhook";
import { webhookKeyHash } from "../src/lib/sepay-config";
import { ensureAutomaticDeliverySlots } from "../src/lib/automatic-delivery";
import { shiftServiceDate } from "../src/lib/preorder-domain";

const original = new URL(process.env.DATABASE_URL!);
assert.equal(original.hostname, "127.0.0.1");
assert.equal(original.port, process.env.TEST_MYSQL_PORT || "3307");
const name = "activity_qa_" + randomUUID().replaceAll("-", "");
const setup = await mysql.createConnection({
  host: original.hostname,
  port: Number(original.port),
  user: decodeURIComponent(original.username),
  password: decodeURIComponent(original.password),
  multipleStatements: true,
});
const target = new URL(original);
target.pathname = "/" + name;
process.env.DATABASE_URL = target.href;
const makeActor = (role: Actor["role"]): Actor => ({
  id: randomUUID(),
  name: "Activity QA",
  email: randomUUID() + "@qa.invalid",
  phone: "0901234567",
  role,
  active: 1,
});
const [a, b, chef, buyer] = [
  makeActor("admin"),
  makeActor("admin"),
  makeActor("chef"),
  makeActor("user"),
];
const chefId = randomUUID(),
  product = randomUUID(),
  proof = randomUUID();
let checks = 0;
function pass(label: string) {
  console.log("PASS", ++checks, label);
}
async function alerts(user = a) {
  return activityAlerts(user);
}
async function clear(kind: "orders" | "payments", user = a) {
  let result = await alerts(user);
  while (result[kind].count)
    result = await seeActivity(user, { kind, items: result[kind].items });
}
async function order(status = "DELIVERED") {
  const id = randomUUID(),
    code = randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase();
  await exec("INSERT INTO orders SET ?", [
    {
      id,
      code,
      user_id: buyer.id,
      chef_id: chefId,
      meal_id: "lunch",
      status,
      payment_status: "PAID_AUTO",
      subtotal: 69000,
      delivery_fee: 0,
      total: 69000,
      recipient: buyer.name,
      phone: buyer.phone,
      address: "QA",
      lat: 0,
      lng: 0,
      chef_lat: 0,
      chef_lng: 0,
      distance_km: 0,
      bank_bin: "970436",
      bank_name: "Vietcombank",
      account_no: "123456789",
      account_name: "QA",
      transfer_content: "TGBD" + code,
      idempotency_key: randomUUID(),
      expires_at: sqlDate(new Date(Date.now() + 600000)),
      payment_confirmed_at: sqlDate(),
      created_at: sqlDate(),
      updated_at: sqlDate(),
    },
  ]);
  return id;
}
async function request(id: string) {
  await submitPaymentRequest(buyer, id, {
    kind: "REFUND",
    amount: 69000,
    note: "Yêu cầu hoàn tiền thử nghiệm",
    phone: buyer.phone,
  });
  return (
    await rows<{ id: string }>(
      "SELECT id FROM payment_exceptions WHERE order_id=?",
      [id],
    )
  )[0].id;
}
async function action(id: string, extra: object) {
  const r = (
    await listPaymentRequests(
      (
        await rows<any>("SELECT order_id FROM payment_exceptions WHERE id=?", [
          id,
        ])
      )[0].order_id,
    )
  )[0] as any;
  return {
    ...extra,
    expectedVersion: Number(r.case_version),
    requestKey: randomUUID(),
    note: "Ghi nhận kiểm thử",
  };
}
try {
  await setup.query(
    "CREATE DATABASE " +
      name +
      " CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci",
  );
  await setup.query("USE " + name);
  for (const f of (await readdir(new URL("../database/", import.meta.url)))
    .filter((f) => f.endsWith(".sql"))
    .sort())
    await setup.query(
      await readFile(new URL("../database/" + f, import.meta.url), "utf8"),
    );
  for (const u of [a, b, chef, buyer])
    await exec(
      "INSERT INTO users (id,name,email,password_hash,phone,role,created_at) VALUES (?,?,?,?,?,?,?)",
      [u.id, u.name, u.email, "fixture", u.phone, u.role, sqlDate()],
    );
  await exec("INSERT INTO chefs SET ?", [
    {
      id: chefId,
      user_id: chef.id,
      name: "Activity QA",
      bio: "QA",
      address: "QA",
      area: "QA",
      lat: 0,
      lng: 0,
      status: "approved",
      bank_bin: "970436",
      bank_name: "Vietcombank",
      account_no: "123456789",
      account_name: "QA",
      created_at: sqlDate(),
    },
  ]);
  await exec("INSERT INTO assets VALUES (?,?,?,?,?,?,?,?)", [
    proof,
    chef.id,
    "document",
    "/qa-proof",
    "qa",
    "image/webp",
    "proof.webp",
    sqlDate(),
  ]);
  await ensureActivitySchema();
  await ensurePaymentRequestSchema();
  const migration = await readFile(
    new URL("../database/024_admin_activity_alerts.sql", import.meta.url),
    "utf8",
  );
  await setup.query(migration);
  await setup.query(migration);
  assert.equal((await alerts()).orders.count, 0);
  assert.equal((await alerts()).payments.count, 0);
  pass("B01 migration repeat does not backfill history");
  await exec(
    "INSERT INTO platform_settings VALUES ('delivery',?) ON DUPLICATE KEY UPDATE value=VALUES(value)",
    [JSON.stringify({ baseFee: 0, perKm: 0 })],
  );
  await exec("INSERT INTO products SET ?", [
    {
      id: product,
      chef_id: chefId,
      name: "QA",
      description: "QA",
      price: 69000,
      image_url: "/icon.svg",
      created_at: sqlDate(),
    },
  ]);
  const input = {
    address: "QA",
    lat: 0,
    lng: 0,
    recipient: "QA",
    phone: buyer.phone,
  };
  const menus: string[] = [];
  const checkoutOrders: string[] = [];
  const sessions = new Map<string, string>();
  for (const mode of ["REGULAR", "TODAY", "TOMORROW"]) {
    const date =
      mode === "TOMORROW" ? shiftServiceDate(serviceDate(), 1) : serviceDate();
    let session = sessions.get(date);
    if (!session) {
      session = randomUUID();
      sessions.set(date, session);
      await exec("INSERT INTO kitchen_sessions VALUES (?,?,?,?,?)", [
        session,
        chefId,
        date,
        true,
        sqlDate(),
      ]);
    }
    const menu = randomUUID(),
      meal = mode === "REGULAR" ? "breakfast" : "lunch",
      end = new Date(Date.now() + 86400000);
    await exec(
      "INSERT INTO daily_menu (id,session_id,product_id,meal_id,cutoff_at,stock) VALUES (?,?,?,?,?,10)",
      [menu, session, product, meal, sqlDate(end)],
    );
    let deliverySlotId: string | undefined;
    if (mode !== "REGULAR") {
      const schedule = randomUUID();
      const start =
        mode === "TODAY"
          ? new Date(Date.now() + 60000)
          : new Date(date + "T06:00:00+07:00");
      await exec(
        "INSERT INTO preorder_meals (id,session_id,meal_id,state,preorder_enabled,opens_at,cutoff_at,cancel_before) VALUES (?,?,?,'published',TRUE,?,?,?)",
        [schedule, session, meal, sqlDate(start), sqlDate(end), sqlDate(start)],
      );
      await ensureAutomaticDeliverySlots();
      deliverySlotId = (
        await rows<any>(
          "SELECT id FROM delivery_slots WHERE schedule_id=? AND enabled=TRUE ORDER BY starts_at LIMIT 1",
          [schedule],
        )
      )[0].id;
    }
    const payload = {
      ...input,
      items: [{ menuId: menu, quantity: 1 }],
      idempotencyKey: randomUUID(),
      ...(deliverySlotId
        ? { deliverySlotId, expectedPreorder: true, serviceDate: date }
        : {}),
    };
    const created = await createOrder(buyer, payload);
    assert.equal((await createOrder(buyer, payload)).id, created.id);
    menus.push(menu);
    checkoutOrders.push(created.id);
  }
  assert.equal((await alerts()).orders.count, 3);
  assert.equal((await alerts(b)).orders.count, 3);
  assert.equal((await alerts()).payments.count, 0);
  pass(
    "B02/03 real checkout regular, same-day and tomorrow, duplicate checkout counts once",
  );
  await transition(
    buyer,
    checkoutOrders[0],
    "CANCELLED",
    "Khách đổi ý trước thanh toán",
  );
  assert.equal((await alerts()).orders.count, 3);
  assert.equal((await alerts()).payments.count, 0);
  pass(
    "B05 unpaid cancellation preserves new order count without creating a refund badge",
  );
  await assert.rejects(
    createOrder(buyer, {
      ...input,
      items: [{ menuId: menus[0], quantity: 99 }],
      idempotencyKey: randomUUID(),
    }),
  );
  const rollbackId = randomUUID();
  await assert.rejects(
    transaction(async (db) => {
      await activityChanged(db, "orders", rollbackId, "PLACED");
      throw Error("rollback");
    }),
  );
  assert.equal((await alerts()).orders.count, 3);
  assert.equal(
    (
      await rows(
        "SELECT sequence FROM admin_activity_events WHERE entity_id=?",
        [rollbackId],
      )
    ).length,
    0,
  );
  pass("B04 rollback and rejected stock leave no alert or outbox");
  const snapshot = await withActivitySnapshot(
    a,
    "orders",
    async () => ({ orders: [] }),
    () => [],
  );
  assert.equal(snapshot.adminActivity.items.length, 0);
  const own = (await alerts()).orders.items[0];
  const foreign = (await alerts(b)).orders.items[0];
  await seeActivity(a, { kind: "orders", items: [foreign] });
  assert.equal((await alerts()).orders.count, 3);
  await seeActivity(a, { kind: "payments", items: [own] });
  assert.equal((await alerts()).orders.count, 3);
  await Promise.all([
    seeActivity(a, { kind: "orders", items: [own] }),
    seeActivity(a, { kind: "orders", items: [own] }),
  ]);
  assert.equal((await alerts()).orders.count, 2);
  assert.equal((await alerts(b)).orders.count, 3);
  pass(
    "B09/10/12/17 read owner, type and snapshot scope, duplicate reads and admin isolation",
  );
  await transaction((db) =>
    activityChanged(db, "orders", own.entityId, "PLACED"),
  );
  assert.equal((await alerts()).orders.count, 2);
  await clear("orders");
  const oid = await order(),
    rid = await request(oid);
  assert.equal((await alerts()).payments.count, 1);
  await clear("payments");
  await submitPaymentResolution(chef, oid, {
    requestId: rid,
    note: "Bằng chứng hoàn tiền",
    evidenceAssetId: proof,
    resolution: "REFUNDED",
  });
  const old = (await alerts()).payments.items[0];
  const v = (await listPaymentRequests(oid))[0] as any;
  const receipt = await action(rid, {
    response: "PARTIAL",
    receivedAmount: 1000,
    expectedAmount: 69000,
    amountVersion: Number(v.amount_version),
  });
  await refundReceipt(buyer, rid, receipt);
  await refundReceipt(buyer, rid, receipt);
  assert.equal((await alerts()).payments.count, 1);
  await seeActivity(a, { kind: "payments", items: [old] });
  assert.equal((await alerts()).payments.count, 1);
  const captured = await withActivitySnapshot(
    a,
    "payments",
    async () => {
      await transaction((db) =>
        activityChanged(db, "payments", rid, "arrived-during-load"),
      );
      return { items: [{ id: rid }] };
    },
    (v) => v.items.map((x) => x.id),
  );
  await seeActivity(a, {
    kind: "payments",
    items: captured.adminActivity.items,
  });
  assert.equal((await alerts()).payments.count, 1);
  pass(
    "B07/11/21 real proof/receipt versions coalesce, replay and stale load/read preserve new updates",
  );
  await clear("payments");
  await refundAdminAction(a, rid, await action(rid, { action: "WARNING" }));
  assert.equal((await alerts()).payments.count, 0);
  await refundAdminAction(
    a,
    rid,
    await action(rid, {
      action: "CONTACT",
      party: "chef",
      outcome: "NO_ANSWER",
      nextContactAt: new Date(Date.now() + 3600000).toISOString(),
    }),
  );
  await exec(
    "UPDATE refund_case_reviews SET next_contact_at=DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 1 SECOND),reminded_at=NULL WHERE exception_id=?",
    [rid],
  );
  await Promise.all([
    processRefundContactReminders(),
    processRefundContactReminders(),
  ]);
  assert.equal((await alerts()).payments.count, 1);
  pass("B08/16 warnings do not create badge, due contact reminder occurs once");
  await clear("payments");
  await refundAdminAction(
    a,
    rid,
    await action(rid, { action: "DISPUTE_REVIEW", decision: "REFUND_PROVEN" }),
  );
  await reviewPaymentException(a, rid, {
    action: "APPROVE",
    note: "Đã kiểm tra chứng từ",
  });
  assert.equal((await alerts(b)).payments.count, 0);
  await refundDispute(buyer, rid, await action(rid, {}));
  assert.equal((await alerts()).payments.count, 1);
  assert.equal((await alerts(b)).payments.count, 1);
  pass(
    "B15 closure clears all admins, post-close dispute creates a fresh alert",
  );
  const cancelled = await order("CANCELLED");
  await transaction(async (db) => {
    const o = await getOrder(cancelled, a, db, true);
    await createCancellationRefundRequest(db, o, "QA hủy", buyer.id);
  });
  const cancelCase = (
    await rows<any>("SELECT id FROM payment_exceptions WHERE order_id=?", [
      cancelled,
    ])
  )[0].id;
  await clear("payments");
  await requestRefundHelp(buyer, cancelled);
  assert.equal((await alerts()).payments.count, 1);
  await clear("payments");
  await requestRefundHelp(buyer, cancelled);
  assert.equal((await alerts()).payments.count, 0);
  await exec(
    "UPDATE refund_followups SET due_at=DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 1 SECOND),block_at=DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 1 SECOND) WHERE exception_id=?",
    [cancelCase],
  );
  await processRefundReminders(new Date(), cancelled);
  assert.equal((await alerts()).payments.count, 1);
  await clear("payments");
  await processRefundReminders(new Date(), cancelled);
  assert.equal((await alerts()).payments.count, 0);
  pass(
    "B05/08 cancellation refund, help and escalation count once per transition",
  );
  const txOrder = await order("ACCEPTED"),
    key = "qa-sepay-key-at-least-32-characters";
  await exec(
    "INSERT INTO sepay_integrations (chef_id,enabled,key_hash,created_at,updated_at) VALUES (?,TRUE,?,?,?)",
    [chefId, webhookKeyHash(key), sqlDate(), sqlDate()],
  );
  await exec("INSERT INTO sepay_order_settings VALUES (?,TRUE)", [txOrder]);
  const record = await getOrder(txOrder, a);
  const body = {
    id: 1001,
    gateway: "Vietcombank",
    transactionDate: sqlDate(new Date(Date.now() + 7 * 3600000)).slice(0, 19),
    accountNumber: "123456789",
    transferType: "in",
    transferAmount: 69000,
    content: record.transfer_content,
    referenceCode: "QA-1001",
  };
  const webhook = () =>
    receiveSePay(
      chefId,
      new Request("http://127.0.0.1/api/webhooks/sepay/" + chefId, {
        method: "POST",
        headers: {
          authorization: "Apikey " + key,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      }),
    );
  await webhook();
  await webhook();
  assert.equal((await alerts()).payments.count, 1);
  pass(
    "B06 repeated real SePay transfer exception produces one reconciliation alert",
  );
  await exec("UPDATE users SET active=FALSE WHERE id=?", [a.id]);
  await assert.rejects(alerts(), { status: 403 });
  await assert.rejects(seeActivity(a, { kind: "orders", items: [] }), {
    status: 403,
  });
  await exec("UPDATE users SET active=TRUE WHERE id=?", [a.id]);
  await assert.rejects(alerts(buyer), { status: 403 });
  await assert.rejects(
    activityAlerts(a, new URLSearchParams("cursor=invalid")),
  );
  await assert.rejects(
    seeActivity(a, { kind: "orders", items: Array(501).fill(own) }),
  );
  pass("B17 revoked access and malformed/bulk inputs rejected");
  await clear("orders");
  const bulk = Array.from({ length: 1001 }, () => ({
    id: randomUUID(),
    entityId: randomUUID(),
  }));
  for (let i = 0; i < bulk.length; i += 100) {
    const chunk = bulk.slice(i, i + 100);
    await transaction(async (db) => {
      for (const x of chunk)
        await activityChanged(db, "orders", x.entityId, "PLACED");
    });
  }
  const first = await alerts();
  assert.equal(first.orders.count, 1001);
  const read: any[] = [];
  let cursor: string | null = null;
  do {
    const p = new URLSearchParams({
      kind: "orders",
      through: String(first.through),
    });
    if (cursor) p.set("cursor", cursor);
    const page = await activityAlerts(a, p);
    read.push(...page.orders.items);
    cursor = page.orders.nextCursor;
  } while (cursor);
  assert.equal(read.length, 1001);
  assert.equal(new Set(read.map((x) => x.id)).size, 1001);
  const initial = await withActivitySnapshot(
    a,
    "orders",
    async () => ({ ids: bulk.map((x) => x.entityId) }),
    (x) => x.ids,
  );
  assert.equal(initial.adminActivity.items.length, 1001);
  for (let i = 0; i < read.length; i += 500)
    await seeActivity(a, { kind: "orders", items: read.slice(i, i + 500) });
  assert.equal((await alerts()).orders.count, 0);
  await transaction((db) =>
    activityChanged(db, "orders", bulk[0].entityId, "PLACED"),
  );
  assert.equal((await alerts()).orders.count, 0);
  pass(
    "B03/18 1001 items paginate and acknowledge without duplicates or replay after read",
  );
  process.env.ADMIN_ACTIVITY_ALERTS_ENABLED = "false";
  assert.equal((await alerts()).payments.count, 0);
  await transaction((db) =>
    activityChanged(db, "orders", randomUUID(), "PLACED"),
  );
  delete process.env.ADMIN_ACTIVITY_ALERTS_ENABLED;
  assert.equal((await alerts()).orders.count, 0);
  assert.ok((await alerts()).payments.count > 0);
  pass(
    "Feature rollback hides counts and stops new writes while preserving history",
  );
  const frames = await rows<{ payload: any }>(
    "SELECT payload FROM realtime_outbox WHERE user_id=? AND JSON_UNQUOTE(JSON_EXTRACT(payload,'$.type'))='admin-activity'",
    [a.id],
  );
  for (const r of frames) {
    const p = typeof r.payload === "string" ? JSON.parse(r.payload) : r.payload;
    assert.deepEqual(Object.keys(p).sort(), ["changed", "kind", "type"]);
  }
  pass("B13/20 persisted realtime events carry no contact or payment details");
  console.log("PASS admin activity integration", checks, "groups");
} finally {
  await pool().end();
  await setup.query("DROP DATABASE IF EXISTS " + name);
  await setup.end();
}
