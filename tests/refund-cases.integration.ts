import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import mysql from "mysql2/promise";
import { exec, rows, pool, sqlDate, transaction } from "../src/lib/db";
import type { Actor } from "../src/lib/domain";
import {
  refundReceipt,
  refundDispute,
  refundAdminAction,
  customerRefunds,
  adminRefundHistory,
  processRefundContactReminders,
} from "../src/lib/refund-cases";
import {
  submitPaymentResolution,
  reviewPaymentException,
  listPaymentRequests,
  listAdminPaymentExceptions,
} from "../src/lib/payment-requests";
import { refundHold, startFollowup } from "../src/lib/refund-store";
import { processRefundReminders } from "../src/lib/refund-reminders";
import { setAdminChefStatus } from "../src/lib/admin-chef-status";
import { applyChef } from "../src/lib/manage";
import { contactPhone, contactPhoneSchema } from "../src/lib/contact-phone";
import { chefSchema } from "../src/lib/validation";
import { notificationList } from "../src/lib/notifications";

const original = new URL(process.env.DATABASE_URL!);
assert.equal(original.hostname, "127.0.0.1");
assert.equal(original.port, process.env.TEST_MYSQL_PORT || "3307");
const dbName = "refund_case_qa_" + randomUUID().replaceAll("-", "");
const setup = await mysql.createConnection({
  host: original.hostname,
  port: Number(original.port),
  user: decodeURIComponent(original.username),
  password: decodeURIComponent(original.password),
  multipleStatements: true,
});
const target = new URL(original);
target.pathname = "/" + dbName;
process.env.DATABASE_URL = target.href;
const actor = (role: Actor["role"]): Actor => ({
  id: randomUUID(),
  role,
  name: "Refund QA",
  email: randomUUID() + "@qa.invalid",
  phone: "0901234567",
  active: 1,
});
const [buyer, other, chef, admin, otherAdmin] = [
  actor("user"),
  actor("user"),
  actor("chef"),
  actor("admin"),
  actor("admin"),
];
const chefId = randomUUID(),
  proofId = randomUUID();
let count = 0;
function pass(title: string) {
  count++;
  console.log("PASS", String(count).padStart(2, "0"), title);
}
async function makeCase(status = "OPEN", amount = 74000, mandatory = true) {
  const id = randomUUID(),
    orderId = randomUUID(),
    code = randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase();
  await exec(
    "INSERT INTO orders (id,code,user_id,chef_id,meal_id,status,payment_status,subtotal,delivery_fee,total,recipient,phone,address,lat,lng,chef_lat,chef_lng,distance_km,bank_bin,bank_name,account_no,account_name,transfer_content,idempotency_key,expires_at,payment_confirmed_at,created_at,updated_at) VALUES (?,?,?,?,?,'CANCELLED','REFUND_PENDING',?,0,?,?,?,?,0,0,0,0,0,'970436','QA','1234567890','QA',?,?,?,?,?,?)",
    [
      orderId,
      code,
      buyer.id,
      chefId,
      "lunch",
      amount,
      amount,
      buyer.name,
      buyer.phone,
      "Địa chỉ thử nghiệm",
      "TGBD" + code,
      randomUUID(),
      sqlDate(new Date(Date.now() + 600000)),
      sqlDate(),
      sqlDate(),
      sqlDate(),
    ],
  );
  await exec(
    "INSERT INTO payment_exceptions VALUES (?,?,?,'REFUND',?,'Hoàn tiền thử nghiệm',?,?)",
    [id, orderId, buyer.id, amount, status, sqlDate()],
  );
  await exec(
    "INSERT INTO payment_request_details (exception_id,order_id,contact_phone) VALUES (?,?,?)",
    [id, orderId, buyer.phone],
  );
  await transaction((db) => startFollowup(db, id, chefId, mandatory));
  return { id, orderId };
}
async function value(id: string) {
  const [r] = await rows<any>(
    "SELECT order_id FROM payment_request_details WHERE exception_id=?",
    [id],
  );
  return (await listPaymentRequests(r.order_id))[0] as any;
}
async function receipt(
  id: string,
  response = "FULL",
  receivedAmount?: number,
  key = randomUUID(),
) {
  const v = await value(id);
  return {
    response,
    receivedAmount,
    expectedAmount: Number(v.amount),
    requestKey: key,
    expectedVersion: Number(v.case_version),
    amountVersion: Number(v.amount_version),
  };
}
async function action(id: string, extra: Record<string, unknown>) {
  const v = await value(id);
  return {
    ...extra,
    expectedVersion: Number(v.case_version),
    requestKey: randomUUID(),
    note: "Ghi nhận xử lý thử nghiệm",
  };
}
const proof = (id: string) => ({
  requestId: id,
  evidenceAssetId: proofId,
  note: "Bằng chứng giao dịch thử",
  resolution: "REFUNDED",
});
async function eventCount(id: string, action: string) {
  return Number(
    (
      await rows<any>(
        "SELECT COUNT(*) n FROM refund_case_events WHERE exception_id=? AND action=?",
        [id, action],
      )
    )[0].n,
  );
}
let created = false;
try {
  await setup.query(
    "CREATE DATABASE " +
      dbName +
      " CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci",
  );
  created = true;
  await setup.query("USE " + dbName);
  for (const f of (await readdir(new URL("../database/", import.meta.url)))
    .filter((f) => f.endsWith(".sql"))
    .sort())
    await setup.query(
      await readFile(new URL("../database/" + f, import.meta.url), "utf8"),
    );
  for (const a of [buyer, other, chef, admin, otherAdmin])
    await exec(
      "INSERT INTO users (id,name,email,phone,password_hash,role,active,created_at) VALUES (?,?,?,?,?,?,?,?)",
      [a.id, a.name, a.email, a.phone, "fixture", a.role, 1, sqlDate()],
    );
  await exec(
    "INSERT INTO chefs (id,user_id,name,bio,address,area,lat,lng,status,created_at) VALUES (?,?,?,?,?,?,0,0,'approved',?)",
    [
      chefId,
      chef.id,
      "Bếp QA",
      "Giới thiệu thử",
      "Địa chỉ thử",
      "Khu vực",
      sqlDate(),
    ],
  );
  await exec("INSERT INTO assets VALUES (?,?,?,?,?,?,?,?)", [
    proofId,
    chef.id,
    "document",
    "/qa-proof",
    "qa-proof",
    "image/webp",
    "proof.webp",
    sqlDate(),
  ]);
  const a = await makeCase();
  assert.equal(
    (await customerRefunds(other, new URLSearchParams())).items.length,
    0,
  );
  await assert.rejects(customerRefunds(other, new URLSearchParams(), a.id), {
    status: 404,
  });
  await assert.rejects(refundReceipt(other, a.id, await receipt(a.id)));
  await assert.rejects(refundReceipt(chef, a.id, await receipt(a.id)));
  await assert.rejects(refundReceipt(admin, a.id, await receipt(a.id)));
  pass("HT-21/43 ownership and no confirmation on behalf of customers");
  const full = await receipt(a.id);
  await Promise.all([
    refundReceipt(buyer, a.id, full),
    refundReceipt(buyer, a.id, full),
  ]);
  const firstConfirm = (await value(a.id)).confirmed_at;
  assert.equal(await eventCount(a.id, "RECEIPT"), 1);
  await refundReceipt(buyer, a.id, await receipt(a.id));
  assert.equal((await value(a.id)).confirmed_at, firstConfirm);
  assert.equal((await value(a.id)).status, "OPEN");
  assert.equal((await value(a.id)).received_amount, 74000);
  pass("HT-29/33 confirmation before proof, repeat and concurrency");
  await assert.rejects(
    refundReceipt(buyer, a.id, {
      ...full,
      response: "PARTIAL",
      receivedAmount: 3,
    }),
    { status: 409 },
  );
  await assert.rejects(
    refundReceipt(buyer, a.id, {
      ...(await receipt(a.id)),
      response: "NOT_RECEIVED",
    }),
    { status: 409 },
  );
  pass("HT-33/37 idempotency payload conflict and wrong-confirmation route");
  await submitPaymentResolution(chef, a.orderId, proof(a.id));
  await reviewPaymentException(admin, a.id, {
    action: "APPROVE",
    note: "Đã kiểm tra biên lai",
  });
  assert.equal((await value(a.id)).status, "REFUNDED");
  assert.equal(
    (await customerRefunds(buyer, new URLSearchParams(), a.id)).items[0]
      .receipt_response,
    "FULL",
  );
  pass("HT-30 proof then review preserve independent customer confirmation");
  const review = await makeCase();
  await submitPaymentResolution(chef, review.orderId, proof(review.id));
  assert.equal(
    (await customerRefunds(buyer, new URLSearchParams())).counts.confirm,
    1,
  );
  await refundReceipt(
    buyer,
    review.id,
    await receipt(review.id, "PARTIAL", 40000),
  );
  assert.equal((await value(review.id)).disputed, 1);
  assert.equal((await value(review.id)).received_amount, 40000);
  await assert.rejects(
    reviewPaymentException(admin, review.id, {
      action: "APPROVE",
      note: "Không được bỏ qua tranh chấp",
    }),
    { status: 409 },
  );
  pass("HT-34/36 partial response disputes proof and blocks approval");
  await assert.rejects(
    refundAdminAction(
      admin,
      review.id,
      await action(review.id, {
        action: "DISPUTE_REVIEW",
        decision: "REFUND_PROVEN",
        evidenceAssetId: randomUUID(),
      }),
    ),
  );
  await refundAdminAction(
    admin,
    review.id,
    await action(review.id, {
      action: "DISPUTE_REVIEW",
      decision: "MORE_REFUND",
    }),
  );
  assert.equal((await value(review.id)).status, "OPEN");
  assert.equal((await value(review.id)).disputed, 0);
  await submitPaymentResolution(chef, review.orderId, proof(review.id));
  assert.equal((await value(review.id)).disputed, 1);
  await refundReceipt(buyer, review.id, await receipt(review.id));
  assert.equal((await value(review.id)).disputed, 1);
  await refundAdminAction(
    admin,
    review.id,
    await action(review.id, {
      action: "DISPUTE_REVIEW",
      decision: "REFUND_PROVEN",
    }),
  );
  await reviewPaymentException(admin, review.id, {
    action: "APPROVE",
    note: "Đã đối chiếu đủ chứng từ",
  });
  pass(
    "HT-40 dispute investigation requires proof and rechecks after new evidence",
  );
  const silent = await makeCase();
  await submitPaymentResolution(chef, silent.orderId, proof(silent.id));
  await reviewPaymentException(admin, silent.id, {
    action: "APPROVE",
    note: "Đã xác minh độc lập",
  });
  assert.notEqual((await value(silent.id)).receipt_response, "FULL");
  await refundReceipt(buyer, silent.id, await receipt(silent.id));
  assert.equal((await value(silent.id)).status, "REFUNDED");
  pass("HT-31/39 admin can approve silence without impersonating customer");
  await refundDispute(buyer, silent.id, await action(silent.id, {}));
  assert.equal((await value(silent.id)).after_closed, 1);
  assert.equal((await value(silent.id)).status, "REFUNDED");
  assert.equal(await refundHold(chefId), false);
  const before = await eventCount(silent.id, "DISPUTE");
  await refundDispute(buyer, silent.id, await action(silent.id, {}));
  assert.equal(await eventCount(silent.id, "DISPUTE"), before);
  pass("HT-37/38 after-close review, one active dispute and no bank reversal");
  await refundAdminAction(
    admin,
    silent.id,
    await action(silent.id, {
      action: "DISPUTE_REVIEW",
      decision: "REFUND_PROVEN",
    }),
  );
  const changed = await makeCase();
  await adminRefundHistory(admin, changed.id);
  const stale = await receipt(changed.id);
  await exec("UPDATE payment_exceptions SET amount=75000 WHERE id=?", [
    changed.id,
  ]);
  await assert.rejects(refundReceipt(buyer, changed.id, stale), {
    status: 409,
  });
  const newPayload = await receipt(changed.id); // read reports new amount version after a rejected transaction rolls back lazy synchronization
  await assert.rejects(
    refundReceipt(buyer, changed.id, { ...newPayload, amountVersion: 1 }),
    { status: 409 },
  );
  // Admin opens current case to persist amount synchronization.
  await adminRefundHistory(admin, changed.id);
  await refundReceipt(buyer, changed.id, await receipt(changed.id));
  assert.equal((await value(changed.id)).received_amount, 75000);
  pass("HT-35/41 amount revisions require fresh confirmation");
  const contact = await makeCase();
  await assert.rejects(
    refundAdminAction(
      buyer,
      contact.id,
      await action(contact.id, {
        action: "CONTACT",
        party: "chef",
        outcome: "NO_ANSWER",
      }),
    ),
    { status: 403 },
  );
  const note = "PRIVATE QA NOTE";
  const ap = await action(contact.id, {
    action: "CONTACT",
    party: "chef",
    outcome: "NO_ANSWER",
  });
  ap.note = note;
  await Promise.all([
    refundAdminAction(admin, contact.id, ap),
    refundAdminAction(admin, contact.id, ap),
  ]);
  assert.equal(await eventCount(contact.id, "CONTACT"), 1);
  const cv = await customerRefunds(buyer, new URLSearchParams(), contact.id);
  assert.equal(JSON.stringify(cv).includes(note), false);
  pass("HT-05/43 contact history privacy and replay");
  const warned = await action(contact.id, { action: "WARNING" });
  await refundAdminAction(admin, contact.id, warned);
  await refundAdminAction(admin, contact.id, warned);
  assert.equal(await eventCount(contact.id, "WARNING"), 1);
  await assert.rejects(
    refundAdminAction(
      admin,
      contact.id,
      await action(contact.id, { action: "WARNING" }),
    ),
    { status: 429 },
  );
  pass("HT-07/08 warnings idempotent and 30-minute cooldown");
  await assert.rejects(
    refundAdminAction(
      admin,
      contact.id,
      await action(contact.id, {
        action: "CONTACT",
        party: "chef",
        outcome: "PROMISED",
      }),
    ),
  );
  await assert.rejects(
    refundAdminAction(
      admin,
      contact.id,
      await action(contact.id, {
        action: "CONTACT",
        party: "chef",
        outcome: "PROMISED",
        nextContactAt: new Date(Date.now() - 60000).toISOString(),
      }),
    ),
  );
  const oldDeadline = (await value(contact.id)).due_at;
  await refundAdminAction(
    admin,
    contact.id,
    await action(contact.id, {
      action: "CONTACT",
      party: "chef",
      outcome: "PROMISED",
      nextContactAt: new Date(Date.now() + 3600000).toISOString(),
    }),
  );
  assert.equal((await value(contact.id)).due_at, oldDeadline);
  await exec(
    "UPDATE refund_case_reviews SET next_contact_at=DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 1 SECOND) WHERE exception_id=?",
    [contact.id],
  );
  await Promise.all([
    processRefundContactReminders(),
    processRefundContactReminders(),
  ]);
  assert.equal(
    Number(
      (
        await rows<any>(
          "SELECT COUNT(*) n FROM notification_context WHERE order_id=? AND event_type='REFUND_CONTACT_DUE'",
          [contact.orderId],
        )
      )[0].n,
    ),
    2,
  );
  pass("HT-06/08 scheduled followup does not extend refund deadline");
  const fresh = await makeCase();
  await assert.rejects(
    setAdminChefStatus(admin, chefId, {
      status: "suspended",
      reason: "Chưa cảnh báo",
      sourceRequestId: fresh.id,
      expectedStatus: "approved",
    }),
    { status: 409 },
  );
  await setAdminChefStatus(admin, chefId, {
    status: "suspended",
    reason: "Có rủi ro cần can thiệp",
    sourceRequestId: fresh.id,
    expectedStatus: "approved",
    emergency: true,
    requestKey: randomUUID(),
  });
  assert.equal(
    (await rows<any>("SELECT status FROM chefs WHERE id=?", [chefId]))[0]
      .status,
    "suspended",
  );
  pass(
    "HT-10/11 emergency requires reason and normal suspension needs warning",
  );
  await exec(
    "UPDATE refund_followups SET block_at=DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 1 SECOND) WHERE exception_id=?",
    [fresh.id],
  );
  await submitPaymentResolution(chef, fresh.orderId, proof(fresh.id));
  await assert.rejects(
    setAdminChefStatus(admin, chefId, {
      status: "approved",
      reason: "Kiểm tra mở lại",
    }),
    { status: 409 },
  );
  await reviewPaymentException(admin, fresh.id, {
    action: "APPROVE",
    note: "Đã kiểm tra biên lai hoàn",
  });
  assert.equal(
    (await rows<any>("SELECT status FROM chefs WHERE id=?", [chefId]))[0]
      .status,
    "suspended",
  );
  await setAdminChefStatus(admin, chefId, {
    status: "approved",
    reason: "Đã xử lý đủ căn cứ",
  });
  pass("HT-13/14 manual suspension remains after clearing automatic hold");
  await exec("UPDATE users SET active=FALSE WHERE id=?", [chef.id]);
  await assert.rejects(
    submitPaymentResolution(chef, contact.orderId, proof(contact.id)),
    { status: 403 },
  );
  await exec("UPDATE chefs SET status='suspended' WHERE id=?", [chefId]);
  await assert.rejects(
    setAdminChefStatus(admin, chefId, {
      status: "approved",
      reason: "Mở lại thử",
    }),
    { status: 409 },
  );
  await exec("UPDATE users SET active=TRUE WHERE id=?", [chef.id]);
  await exec("UPDATE users SET active=FALSE WHERE id=?", [otherAdmin.id]);
  await assert.rejects(
    refundAdminAction(
      otherAdmin,
      contact.id,
      await action(contact.id, {
        action: "CONTACT",
        party: "chef",
        outcome: "NO_ANSWER",
      }),
    ),
    { status: 403 },
  );
  await exec("UPDATE chefs SET status='approved' WHERE id=?", [chefId]);
  pass("HT-17/43 revoked sessions cannot resume or update cases");
  const race = await makeCase();
  await submitPaymentResolution(chef, race.orderId, proof(race.id));
  const ra = await receipt(race.id, "NOT_RECEIVED");
  const rv = await value(race.id);
  const outcomes = await Promise.allSettled([
    refundReceipt(buyer, race.id, ra),
    reviewPaymentException(admin, race.id, {
      action: "APPROVE",
      expectedVersion: Number(rv.case_version),
      note: "Kiểm tra song song",
    }),
  ]);
  assert.equal(outcomes.filter((o) => o.status === "fulfilled").length, 1);
  const raced = await value(race.id);
  assert.ok(raced.status === "REFUNDED" || raced.disputed === 1);
  pass(
    "HT-20/44 concurrent dispute and approval preserve one consistent outcome",
  );
  await assert.rejects(
    refundReceipt(buyer, contact.id, {
      ...(await receipt(contact.id, "PARTIAL", 1)),
      receivedAmount: -1,
    }),
  );
  for (const n of [0, 74000, 75000, 1.5])
    await assert.rejects(
      refundReceipt(buyer, contact.id, await receipt(contact.id, "PARTIAL", n)),
    );
  const notVerified = await makeCase("OPEN", 74000, false);
  await assert.rejects(
    refundReceipt(buyer, notVerified.id, await receipt(notVerified.id)),
    { status: 409 },
  );
  assert.equal(await refundHold(chefId), false);
  pass(
    "HT-19/28/35 unverified amounts and invalid partial amounts cannot confirm",
  );
  const listBefore = await customerRefunds(
    buyer,
    new URLSearchParams({ tab: "active" }),
  );
  for (let i = 0; i < 25; i++) await makeCase();
  const p1 = await customerRefunds(
    buyer,
    new URLSearchParams({ tab: "active" }),
  );
  assert.equal(p1.items.length, 20);
  assert.ok(p1.nextCursor);
  const p2 = await customerRefunds(
    buyer,
    new URLSearchParams({ tab: "active", cursor: p1.nextCursor }),
  );
  assert.equal(
    p2.items.filter((p) => p1.items.some((q) => q.id === p.id)).length,
    0,
  );
  assert.equal(p1.counts.active, listBefore.counts.active + 25);
  pass("HT-26/55 stable cursor pagination and independent counts");
  const perfStart = Date.now();
  for (let i = 25; i < 1000; i++) await makeCase();
  const large = await customerRefunds(
    buyer,
    new URLSearchParams({ tab: "active" }),
  );
  assert.equal(large.items.length, 20);
  assert.equal(large.counts.active, listBefore.counts.active + 1000);
  const independentlyCounted = (
    await rows<any>(
      "SELECT COUNT(*) n FROM payment_request_details d JOIN orders o ON o.id=d.order_id WHERE o.user_id=?",
      [buyer.id],
    )
  )[0].n;
  assert.equal(
    Object.values(large.counts).reduce((a, b) => a + b, 0),
    Number(independentlyCounted),
  );
  console.log("QA 1000-row fixture and first page ms", Date.now() - perfStart);
  pass(
    "HT-55 thousand-row dataset stays paginated and counts match independent query",
  );
  const amountZero = await makeCase("OPEN", 0);
  assert.equal((await value(amountZero.id)).receipt_eligible, 0);
  const legacy = await makeCase("REFUNDED");
  await exec(
    "UPDATE refund_followups SET due_at=NULL,block_at=NULL WHERE exception_id=?",
    [legacy.id],
  );
  const legacyHistory = await customerRefunds(
    buyer,
    new URLSearchParams({ tab: "history" }),
  );
  assert.ok(legacyHistory.items.some((v) => v.id === legacy.id));
  assert.notEqual((await value(legacy.id)).receipt_response, "FULL");
  pass(
    "HT-27 migration does not mark historical confirmations or create tasks",
  );
  assert.equal(contactPhone(" 090 123 4567 "), "0901234567");
  assert.equal(contactPhone("+84 901 234 567"), "+84901234567");
  assert.equal(contactPhone("invalid"), null);
  assert.throws(() => contactPhoneSchema.parse(""));
  const application = {
    name: "Bếp mới QA",
    bio: "Bếp gia đình kiểm thử",
    address: "Địa chỉ bếp kiểm thử",
    area: "Khu vực",
    lat: 0,
    lng: 0,
    radiusKm: 5,
  };
  assert.throws(() => chefSchema.parse(application));
  assert.throws(() => chefSchema.parse({ ...application, phone: "abc" }));
  await applyChef(other, { ...application, phone: "090 777 8888" });
  assert.equal(
    (await rows<any>("SELECT phone FROM users WHERE id=?", [other.id]))[0]
      .phone,
    "0907778888",
  );
  pass("HT-02/03 required chef phone, normalization and persisted contact");
  const migration = await readFile(
    new URL("../database/023_refund_receipts.sql", import.meta.url),
    "utf8",
  );
  await setup.query(migration);
  await setup.query(migration);
  assert.equal((await value(a.id)).confirmed_at, firstConfirm);
  assert.ok((await listAdminPaymentExceptions()).length);
  pass("HT-51 repeat migration preserves history, money and confirmations");
  const normal = await makeCase();
  const warningInput = await action(normal.id, { action: "WARNING" });
  await assert.rejects(
    refundAdminAction(admin, normal.id, { ...warningInput, note: "   " }),
  );
  await refundAdminAction(admin, normal.id, warningInput);
  await refundAdminAction(
    admin,
    normal.id,
    await action(normal.id, {
      action: "CONTACT",
      party: "chef",
      outcome: "REFUSED",
    }),
  );
  const suspend = {
    status: "suspended",
    sourceRequestId: normal.id,
    expectedStatus: "approved",
    reason: "Đã cảnh báo và bếp từ chối",
    requestKey: randomUUID(),
  };
  await setAdminChefStatus(admin, chefId, suspend);
  await setAdminChefStatus(admin, chefId, suspend);
  assert.equal(await eventCount(normal.id, "CHEF_STATUS"), 1);
  await assert.rejects(
    setAdminChefStatus(admin, chefId, { ...suspend, reason: "Nội dung khác" }),
    { status: 409 },
  );
  pass(
    "HT-11/12 normal suspension, retry, required reason and conflicting payload",
  );
  await submitPaymentResolution(chef, normal.orderId, proof(normal.id));
  await reviewPaymentException(admin, normal.id, {
    action: "APPROVE",
    note: "Đã kiểm tra lần cuối",
  });
  const sessionId = randomUUID(),
    scheduledId = randomUUID();
  await exec(
    "INSERT INTO kitchen_sessions VALUES (?,?,DATE(TIMESTAMPADD(HOUR,31,UTC_TIMESTAMP())),FALSE,?)",
    [sessionId, chefId, sqlDate()],
  );
  await exec(
    "INSERT INTO preorder_meals (id,session_id,meal_id,state,preorder_enabled,opens_at,cutoff_at,cancel_before) VALUES (?,?,'lunch','published',TRUE,?,?,?)",
    [
      scheduledId,
      sessionId,
      sqlDate(new Date(Date.now() + 86400000)),
      sqlDate(new Date(Date.now() + 90000000)),
      sqlDate(new Date(Date.now() + 82800000)),
    ],
  );
  const openDisputes = await rows<{ exception_id: string }>(
    "SELECT exception_id FROM refund_case_reviews WHERE disputed=TRUE",
  );
  if (openDisputes.length)
    await assert.rejects(
      setAdminChefStatus(admin, chefId, {
        status: "approved",
        reason: "Chưa kết luận hết tranh chấp",
      }),
      { status: 409 },
    );
  for (const d of openDisputes)
    await refundAdminAction(
      admin,
      d.exception_id,
      await action(d.exception_id, {
        action: "DISPUTE_REVIEW",
        decision: "REFUND_PROVEN",
      }),
    );
  await setAdminChefStatus(admin, chefId, {
    status: "approved",
    reason: "Đã kiểm tra lịch bán còn lại",
  });
  assert.equal(
    (
      await rows<any>("SELECT is_open FROM kitchen_sessions WHERE id=?", [
        sessionId,
      ])
    )[0].is_open,
    0,
  );
  assert.equal(
    (
      await rows<any>("SELECT state FROM preorder_meals WHERE id=?", [
        scheduledId,
      ])
    )[0].state,
    "published",
  );
  pass(
    "HT-18 scheduled menus preserved and closed sessions do not open automatically",
  );
  const rollback = await makeCase();
  const rollbackInput = await receipt(rollback.id);
  await setup.query(
    "CREATE TRIGGER qa_refund_fail BEFORE INSERT ON notifications FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='QA forced failure'",
  );
  await assert.rejects(refundReceipt(buyer, rollback.id, rollbackInput));
  assert.equal(await eventCount(rollback.id, "RECEIPT"), 0);
  assert.notEqual((await value(rollback.id)).receipt_response, "FULL");
  await setup.query("DROP TRIGGER qa_refund_fail");
  await refundReceipt(buyer, rollback.id, rollbackInput);
  assert.equal(await eventCount(rollback.id, "RECEIPT"), 1);
  pass(
    "HT-47 transaction failure rolls back response, event and outbox; retry succeeds",
  );
  await exec("UPDATE users SET phone='0907654321' WHERE id=?", [chef.id]);
  assert.equal(
    (await listAdminPaymentExceptions()).find((v) => v.id === rollback.id)
      ?.chef_phone,
    "0907654321",
  );
  assert.equal((await value(rollback.id)).contact_phone, buyer.phone);
  pass("HT-01/09 current chef phone and customer snapshot remain independent");
  const staleAction = await action(contact.id, { action: "WARNING" });
  await submitPaymentResolution(chef, contact.orderId, proof(contact.id));
  await refundAdminAction(
    admin,
    contact.id,
    await action(contact.id, {
      action: "DISPUTE_REVIEW",
      decision: "INVESTIGATE",
    }),
  ).catch(() => {});
  await reviewPaymentException(admin, contact.id, {
    action: "APPROVE",
    note: "Đã kiểm tra chứng từ liên hệ",
  });
  await assert.rejects(refundAdminAction(admin, contact.id, staleAction), {
    status: 409,
  });
  pass("HT-20 closed case rejects stale warning and suspension inputs");
  const promised = await makeCase();
  await refundAdminAction(
    admin,
    promised.id,
    await action(promised.id, { action: "WARNING" }),
  );
  await refundAdminAction(
    admin,
    promised.id,
    await action(promised.id, {
      action: "CONTACT",
      party: "chef",
      outcome: "PROMISED",
      nextContactAt: new Date(Date.now() + 3600000).toISOString(),
    }),
  );
  await assert.rejects(
    setAdminChefStatus(admin, chefId, {
      status: "suspended",
      reason: "Chưa đến giờ hẹn",
      sourceRequestId: promised.id,
    }),
    { status: 409 },
  );
  pass(
    "HT-06/10 promised refunds do not count as missed appointments before the agreed time",
  );
  const disabled = await makeCase();
  await submitPaymentResolution(chef, disabled.orderId, proof(disabled.id));
  await refundDispute(buyer, disabled.id, await action(disabled.id, {}));
  process.env.REFUND_TRACKING_ENABLED = "false";
  assert.equal(
    (await customerRefunds(buyer, new URLSearchParams())).enabled,
    false,
  );
  await assert.rejects(
    refundReceipt(buyer, disabled.id, await receipt(disabled.id)),
    { status: 503 },
  );
  await assert.rejects(
    reviewPaymentException(admin, disabled.id, {
      action: "APPROVE",
      note: "Không được bỏ qua tranh chấp",
    }),
    { status: 409 },
  );
  delete process.env.REFUND_TRACKING_ENABLED;
  assert.equal((await value(disabled.id)).disputed, 1);
  pass("HT-51 feature rollback preserves data and backend dispute safeguards");
  const phoneCase = await makeCase();
  const reminder = await action(phoneCase.id, { action: "PHONE_REMINDER" });
  await refundAdminAction(admin, phoneCase.id, reminder);
  await refundAdminAction(admin, phoneCase.id, reminder);
  const system = await notificationList(chef.id, "chef", "system");
  const reminders = system.notifications.filter(
    (n) => n.order_id === phoneCase.orderId,
  );
  assert.equal(reminders.length, 1);
  assert.equal(reminders[0].event_type, "CHEF_PHONE_REMINDER");
  assert.equal(reminders[0].category, "system");
  assert.equal(reminders[0].href, "/me/settings");
  assert.equal(reminders[0].is_read, 0);
  assert.ok(!reminders[0].body.includes(reminder.note));
  pass(
    "Admin phone reminder appears once in chef system inbox without private notes",
  );
  const uiCase = await makeCase();
  await submitPaymentResolution(chef, uiCase.orderId, proof(uiCase.id));
  const selectedCases = await customerRefunds(
    buyer,
    new URLSearchParams({ ids: uiCase.id }),
  );
  assert.equal(selectedCases.items.length, 1);
  assert.equal(selectedCases.items[0].group_id, "confirm");
  assert.equal(
    (await customerRefunds(other, new URLSearchParams({ ids: uiCase.id })))
      .items.length,
    0,
  );
  await refundReceipt(buyer, uiCase.id, await receipt(uiCase.id));
  assert.equal(
    (await customerRefunds(buyer, new URLSearchParams({ ids: uiCase.id })))
      .items[0].group_id,
    "active",
  );
  const samples = await rows<{ id: string }>(
    "SELECT e.id FROM payment_exceptions e JOIN orders o ON o.id=e.order_id JOIN payment_request_details d ON d.exception_id=e.id WHERE o.user_id=? LIMIT 32",
    [buyer.id],
  );
  const snapshot = await customerRefunds(
    buyer,
    new URLSearchParams({ ids: samples.map((v) => v.id).join(",") }),
  );
  assert.equal(snapshot.items.length, samples.length);
  assert.equal(snapshot.nextCursor, null);
  await assert.rejects(
    customerRefunds(buyer, new URLSearchParams({ ids: "bad' OR 1=1" })),
  );
  await assert.rejects(
    customerRefunds(
      buyer,
      new URLSearchParams({ ids: Array(101).fill(uiCase.id).join(",") }),
    ),
  );
  pass(
    "R14/17 customer snapshot refresh preserves ownership, returns all selected cases and updated groups",
  );
  console.log("PASS refund cases integration", count, "groups");
} finally {
  if (created) {
    await pool().end();
    await setup.query("DROP DATABASE " + dbName);
  }
  await setup.end();
}
