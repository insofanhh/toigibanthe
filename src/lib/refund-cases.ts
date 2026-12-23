import { activityChanged, closeActivity } from "./admin-activity-alerts";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { rows, exec, transaction, sqlDate, type DB } from "./db";
import { AppError } from "./http";
import { type Actor, parseUTC } from "./domain";
import { getOrder } from "./orders";
import { ensurePaymentRequestSchema } from "./payment-request-store";
import { REFUND_CASE_FIELDS, REFUND_CASE_JOIN } from "./refund-case-schema";
import { FOLLOWUP_FIELDS } from "./refund-store";
import { requireRefundTracking, refundTrackingEnabled } from "./refund-feature";
import { notify, notifyOrderAdmins } from "./notifications";
import { analyticsLive } from "./analytics";

const closed = (status: string) => ["REFUNDED", "RESOLVED"].includes(status);
const token = z.string().min(8).max(100);
const baseInput = z.object({
  requestKey: token,
  expectedVersion: z.number().int().min(0),
});
type Case = Record<string, any>;
export async function activeRefundActor(user: Actor, db: DB, role?: string) {
  const [actual] = await rows<{ role: string; active: number }>(
    "SELECT role,active FROM users WHERE id=?",
    [user.id],
    db,
  );
  if (
    !actual?.active ||
    actual.role !== user.role ||
    (role && actual.role !== role)
  )
    throw new AppError("Quyền tài khoản đã thay đổi. Hãy đăng nhập lại.", 403);
}
export async function lockRefundCase(user: Actor, id: string, db: DB) {
  const [initial] = await rows<{ order_id: string }>(
    "SELECT d.order_id FROM payment_request_details d WHERE d.exception_id=?",
    [id],
    db,
  );
  if (!initial) throw new AppError("Không tìm thấy yêu cầu.", 404);
  const order = await getOrder(initial.order_id, user, db, true);
  const [e] = await rows<Case>(
    "SELECT e.* FROM payment_exceptions e WHERE id=? FOR UPDATE",
    [id],
    db,
  );
  await rows(
    "SELECT exception_id FROM payment_request_details WHERE exception_id=? FOR UPDATE",
    [id],
    db,
  );
  await rows(
    "SELECT exception_id FROM refund_followups WHERE exception_id=? FOR UPDATE",
    [id],
    db,
  );
  await exec(
    "INSERT IGNORE INTO refund_receipts (exception_id,expected_amount,updated_at) VALUES (?,?,?)",
    [id, e.amount, sqlDate()],
    db,
  );
  await exec(
    "INSERT IGNORE INTO refund_case_reviews (exception_id) VALUES (?)",
    [id],
    db,
  );
  await rows(
    "SELECT exception_id FROM refund_receipts WHERE exception_id=? FOR UPDATE",
    [id],
    db,
  );
  await rows(
    "SELECT exception_id FROM refund_case_reviews WHERE exception_id=? FOR UPDATE",
    [id],
    db,
  );
  // Changes to the amount invalidate old confirmations without deleting their audit event.
  await exec(
    "UPDATE refund_receipts SET amount_version=amount_version+1,version=version+1,expected_amount=?,response='UNKNOWN',received_amount=NULL,confirmed_at=NULL,confirmed_by=NULL WHERE exception_id=? AND expected_amount<>?",
    [e.amount, id, e.amount],
    db,
  );
  const [value] = await rows<Case>(
    `SELECT e.*,d.resolution_type,d.evidence_asset_id,${REFUND_CASE_FIELDS},${FOLLOWUP_FIELDS}
 FROM payment_exceptions e JOIN payment_request_details d ON d.exception_id=e.id
 LEFT JOIN refund_followups f ON f.exception_id=e.id ${REFUND_CASE_JOIN} WHERE e.id=? FOR UPDATE`,
    [id],
    db,
  );
  return { order, value };
}
async function retry(
  db: DB,
  id: string,
  user: Actor,
  key: string,
  action: string,
  detail: unknown,
) {
  const [event] = await rows<{ action: string; detail: unknown }>(
    "SELECT action,detail FROM refund_case_events WHERE exception_id=? AND actor_id=? AND request_key=? FOR UPDATE",
    [id, user.id, key],
    db,
  );
  if (!event) return false;
  const stored =
    typeof event.detail === "string" ? JSON.parse(event.detail) : event.detail;
  if (
    event.action !== action ||
    JSON.stringify(stored) !== JSON.stringify(detail)
  ) {
    // MySQL JSON object key order is not guaranteed.
    const ordered = (o: unknown): string =>
      JSON.stringify(o, Object.keys((o || {}) as object).sort());
    if (event.action !== action || ordered(stored) !== ordered(detail))
      throw new AppError("Khóa thao tác đã được dùng cho nội dung khác.", 409);
  }
  return true;
}
export async function recordCaseEvent(
  db: DB,
  user: Actor,
  id: string,
  action: string,
  detail: unknown,
  key: string = randomUUID(),
) {
  await exec(
    "INSERT INTO refund_case_events VALUES (?,?,?,?,?,?,?,?)",
    [
      randomUUID(),
      id,
      user.id,
      user.role,
      action,
      JSON.stringify(detail),
      key,
      sqlDate(),
    ],
    db,
  );
  await exec(
    "UPDATE refund_receipts SET version=version+1,updated_at=? WHERE exception_id=?",
    [sqlDate(), id],
    db,
  );
  await exec(
    "INSERT INTO audit_logs VALUES (?,?,?,?,?,?)",
    [
      randomUUID(),
      user.id,
      "refund." + action.toLowerCase(),
      id,
      JSON.stringify(detail),
      sqlDate(),
    ],
    db,
  );
  await analyticsLive(db, id);
  if (["SUBMIT", "RECEIPT", "DISPUTE"].includes(action))
    await activityChanged(
      db,
      "payments",
      id,
      "case:" + action + ":" + user.id + ":" + key,
    );
  const [owner] = await rows<{ user_id: string }>(
    "SELECT o.user_id FROM payment_request_details d JOIN orders o ON o.id=d.order_id WHERE d.exception_id=?",
    [id],
    db,
  );
  if (owner)
    await exec(
      "INSERT INTO realtime_outbox VALUES (?,?,?,?,NULL)",
      [
        randomUUID(),
        owner.user_id,
        JSON.stringify({ type: "refund-case-changed" }),
        sqlDate(),
      ],
      db,
    );
}
function version(v: Case, expected: number) {
  if (Number(v.case_version) !== expected)
    throw new AppError("Hồ sơ vừa được cập nhật. Vui lòng tải lại.", 409);
}
async function signal(
  db: DB,
  o: Case,
  id: string,
  event: string,
  title: string,
  body: string,
) {
  await notify(db, o.chef_user_id, "order", title, body, "/orders/" + o.id, {
    scope: "chef",
    eventType: event,
  });
  await notifyOrderAdmins(
    db,
    o.id,
    event,
    title,
    body,
    "/admin?tab=payments&request=" + id,
  );
}
export async function refundReceipt(user: Actor, id: string, raw: unknown) {
  requireRefundTracking();
  const b = baseInput
    .extend({
      response: z.enum(["FULL", "PARTIAL", "NOT_RECEIVED"]),
      expectedAmount: z.number().int().positive(),
      amountVersion: z.number().int().positive(),
      receivedAmount: z.number().int().min(0).optional(),
      note: z.string().trim().max(1000).default(""),
    })
    .parse(raw);
  await ensurePaymentRequestSchema();
  return transaction(async (db) => {
    await activeRefundActor(user, db);
    const { order: o, value: v } = await lockRefundCase(user, id, db);
    if (o.user_id !== user.id)
      throw new AppError("Không tìm thấy yêu cầu của bạn.", 404);
    const { requestKey, expectedVersion, ...detail } = b;
    if (await retry(db, id, user, requestKey, "RECEIPT", detail))
      return { ok: true };
    if (!v.receipt_eligible)
      throw new AppError("Khoản hoàn chưa được xác minh số tiền.", 409);
    if (b.expectedAmount !== Number(v.amount))
      throw new AppError("Số tiền đã thay đổi. Vui lòng kiểm tra lại.", 409);
    if (b.amountVersion !== Number(v.amount_version))
      throw new AppError("Số tiền đã thay đổi. Vui lòng kiểm tra lại.", 409);
    if (v.receipt_response === "FULL" && b.response === "FULL")
      return { ok: true };
    version(v, expectedVersion);
    if (v.receipt_response === "FULL" && b.response !== "FULL")
      throw new AppError(
        "Bạn đã xác nhận đủ tiền. Dùng Báo nhầm để được hỗ trợ.",
        409,
      );
    if (
      b.response === "PARTIAL" &&
      (!b.receivedAmount || b.receivedAmount >= Number(v.amount))
    )
      throw new AppError(
        "Số tiền đã nhận phải lớn hơn 0 và nhỏ hơn khoản cần hoàn.",
      );
    if (closed(v.status) && b.response !== "FULL")
      throw new AppError("Hồ sơ đã duyệt. Chọn Yêu cầu kiểm tra lại.", 409);
    if (
      b.response === "FULL" &&
      b.receivedAmount !== undefined &&
      b.receivedAmount !== Number(v.amount)
    )
      throw new AppError("Số tiền xác nhận không khớp khoản hoàn.");
    const received =
      b.response === "FULL"
        ? Number(v.amount)
        : b.response === "PARTIAL"
          ? b.receivedAmount!
          : 0;
    const disputed =
      b.response !== "FULL" &&
      Boolean(v.evidence_asset_id && v.resolution_type === "REFUNDED");
    await exec(
      "UPDATE refund_receipts SET response=?,received_amount=?,response_amount_version=amount_version,confirmed_at=?,confirmed_by=?,updated_at=? WHERE exception_id=?",
      [b.response, received, sqlDate(), user.id, sqlDate(), id],
      db,
    );
    if (disputed)
      await exec(
        "UPDATE refund_case_reviews SET disputed=TRUE,dispute_reason=?,after_closed=FALSE WHERE exception_id=?",
        [b.note || "Khách chưa nhận đủ tiền theo chứng từ bếp gửi.", id],
        db,
      );
    await recordCaseEvent(
      db,
      user,
      id,
      "RECEIPT",
      { ...detail, receivedAmount: received },
      requestKey,
    );
    // Store the exact submitted payload for stable replay, including omitted optional values.
    await exec(
      "UPDATE refund_case_events SET detail=? WHERE exception_id=? AND actor_id=? AND request_key=?",
      [JSON.stringify(detail), id, user.id, requestKey],
      db,
    );
    await signal(
      db,
      o,
      id,
      "REFUND_RECEIPT",
      b.response === "FULL"
        ? "Khách đã nhận đủ tiền"
        : "Khách chưa nhận đủ tiền",
      `Đơn #${o.code} vừa có phản hồi. Kiểm tra hồ sơ trước khi xử lý tiếp.`,
    );
    return { ok: true };
  });
}
export async function refundDispute(user: Actor, id: string, raw: unknown) {
  requireRefundTracking();
  const b = baseInput
    .extend({ note: z.string().trim().min(5).max(1000) })
    .parse(raw);
  await ensurePaymentRequestSchema();
  return transaction(async (db) => {
    await activeRefundActor(user, db);
    const { order: o, value: v } = await lockRefundCase(user, id, db);
    if (o.user_id !== user.id)
      throw new AppError("Không tìm thấy yêu cầu của bạn.", 404);
    const detail = { note: b.note };
    if (await retry(db, id, user, b.requestKey, "DISPUTE", detail))
      return { ok: true };
    if (v.disputed) return { ok: true };
    version(v, b.expectedVersion);
    if (!v.receipt_eligible)
      throw new AppError(
        "Khoản hoàn chưa xác định. Vui lòng dùng yêu cầu hỗ trợ.",
        409,
      );
    await exec(
      "UPDATE refund_case_reviews SET disputed=TRUE,dispute_reason=?,after_closed=? WHERE exception_id=?",
      [b.note, closed(v.status), id],
      db,
    );
    await recordCaseEvent(db, user, id, "DISPUTE", detail, b.requestKey);
    await signal(
      db,
      o,
      id,
      "REFUND_DISPUTE",
      "Khách yêu cầu kiểm tra lại",
      `Đơn #${o.code} cần kiểm tra lại khoản hoàn. Hãy xem phản hồi của khách.`,
    );
    return { ok: true };
  });
}

export async function refundAdminAction(user: Actor, id: string, raw: unknown) {
  requireRefundTracking();
  const b = baseInput
    .extend({
      action: z.enum([
        "CONTACT",
        "WARNING",
        "PHONE_REMINDER",
        "DISPUTE_REVIEW",
      ]),
      note: z.string().trim().min(5).max(1000),
      party: z.enum(["chef", "customer"]).optional(),
      outcome: z
        .enum([
          "CONTACTED",
          "NO_ANSWER",
          "INVALID_PHONE",
          "PROMISED",
          "REFUSED",
        ])
        .optional(),
      nextContactAt: z.string().datetime().optional(),
      decision: z
        .enum(["MORE_REFUND", "REFUND_PROVEN", "INVESTIGATE"])
        .optional(),
      evidenceAssetId: z.string().uuid().optional(),
    })
    .parse(raw);
  await ensurePaymentRequestSchema();
  return transaction(async (db) => {
    await activeRefundActor(user, db, "admin");
    const { order: o, value: v } = await lockRefundCase(user, id, db);
    const { requestKey, expectedVersion, ...detail } = b;
    if (await retry(db, id, user, requestKey, b.action, detail))
      return { ok: true };
    version(v, expectedVersion);
    if (
      closed(v.status) &&
      !(b.action === "DISPUTE_REVIEW" && v.disputed) &&
      b.action !== "CONTACT"
    )
      throw new AppError("Hồ sơ đã đóng.", 409);
    if (b.action === "CONTACT") {
      if (!b.party || !b.outcome)
        throw new AppError("Chọn bên liên hệ và kết quả.");
      if (b.outcome === "PROMISED" && !b.nextContactAt)
        throw new AppError("Nhập thời điểm hẹn.");
      if (b.nextContactAt && parseUTC(b.nextContactAt).getTime() <= Date.now())
        throw new AppError("Giờ hẹn phải ở tương lai.");
      await exec(
        "UPDATE refund_case_reviews SET next_contact_at=?,reminded_at=NULL WHERE exception_id=?",
        [b.nextContactAt ? sqlDate(new Date(b.nextContactAt)) : null, id],
        db,
      );
    } else if (b.action === "WARNING" || b.action === "PHONE_REMINDER") {
      if (
        v.last_warning_at &&
        Date.now() - parseUTC(v.last_warning_at).getTime() < 30 * 60000
      )
        throw new AppError("Vui lòng chờ 30 phút giữa hai lần nhắc.", 429);
      await exec(
        "UPDATE refund_case_reviews SET last_warning_at=? WHERE exception_id=?",
        [sqlDate(), id],
        db,
      );
      const phoneReminder = b.action === "PHONE_REMINDER";
      const title = phoneReminder
        ? "Bổ sung số liên hệ bếp"
        : "Cảnh báo xử lý hoàn tiền";
      const body = phoneReminder
        ? "Cập nhật số điện thoại trong cài đặt cá nhân để Admin liên hệ."
        : v.receipt_response === "FULL"
          ? `Đơn #${o.code}: khách đã nhận đủ tiền. Hãy bổ sung chứng từ, không chuyển thêm.`
          : `Đơn #${o.code}: ${b.note} ${v.due_at ? "Hạn hiện tại " + parseUTC(v.due_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : ""}`;
      await notify(
        db,
        o.chef_user_id,
        phoneReminder ? "system" : "order",
        title,
        body,
        phoneReminder ? "/me/settings" : "/orders/" + o.id,
        {
          scope: "chef",
          eventType: phoneReminder ? "CHEF_PHONE_REMINDER" : "REFUND_WARNING",
          orderId: o.id,
        },
      );
    } else {
      if (!v.disputed || !b.decision)
        throw new AppError("Không có tranh chấp cần kết luận.", 409);
      if (b.decision !== "INVESTIGATE") {
        const asset = b.evidenceAssetId || v.evidence_asset_id;
        const [proof] = asset
          ? await rows<{ user_id: string; kind: string }>(
              "SELECT user_id,kind FROM assets WHERE id=?",
              [asset],
              db,
            )
          : [];
        if (
          !proof ||
          proof.kind !== "document" ||
          ![user.id, o.chef_user_id].includes(proof.user_id)
        )
          throw new AppError(
            "Cần tham chiếu chứng từ riêng tư của hồ sơ hoặc do Admin tải lên.",
          );
        await exec(
          "UPDATE refund_case_reviews SET disputed=FALSE,dispute_reason=NULL WHERE exception_id=?",
          [id],
          db,
        );
        if (b.decision === "MORE_REFUND" && !closed(v.status)) {
          const { changeFollowup } = await import("./refund-store");
          await exec(
            "UPDATE payment_exceptions SET status='OPEN' WHERE id=?",
            [id],
            db,
          );
          await changeFollowup(db, id, "OPEN");
          await exec(
            "UPDATE payment_request_details SET review_note=?,reviewed_by=?,reviewed_at=? WHERE exception_id=?",
            [b.note, user.id, sqlDate(), id],
            db,
          );
        }
      }
      if (b.decision !== "INVESTIGATE" && closed(v.status))
        await closeActivity(db, id);
      await notify(
        db,
        o.user_id,
        "order",
        "Kết quả kiểm tra khoản hoàn",
        "Đơn #" + o.code + " có kết quả kiểm tra. Mở hồ sơ để xem.",
        "/me/refunds/" + id,
        { scope: "customer", eventType: "REFUND_DISPUTE", orderId: o.id },
      );
      await notify(
        db,
        o.chef_user_id,
        "order",
        "Kết quả kiểm tra khoản hoàn",
        "Đơn #" + o.code + " có cập nhật. Xem yêu cầu để xử lý tiếp.",
        "/orders/" + o.id,
        { scope: "chef", eventType: "REFUND_DISPUTE" },
      );
    }
    await recordCaseEvent(db, user, id, b.action, detail, requestKey);
    return { ok: true };
  });
}

const groupSQL = `CASE WHEN COALESCE(cr.disputed,0)=1 THEN 'active'
 WHEN e.status IN ('RESOLVED','REFUNDED') THEN 'history'
 WHEN e.status='REVIEW' AND d.resolution_type='REFUNDED' AND d.evidence_asset_id IS NOT NULL
 AND e.amount>0 AND (rr.response IS NULL OR rr.expected_amount<>e.amount OR rr.response='UNKNOWN') THEN 'confirm'
 ELSE 'active' END`;
export async function customerRefunds(
  user: Actor,
  params: URLSearchParams,
  id?: string,
) {
  if (!refundTrackingEnabled())
    return {
      enabled: false,
      items: [],
      counts: { active: 0, confirm: 0, history: 0 },
      tab: "active",
      nextCursor: null,
      serverNow: new Date().toISOString(),
    };
  await ensurePaymentRequestSchema();
  const tab = z
    .enum(["active", "confirm", "history"])
    .optional()
    .parse(params.get("tab") || undefined);
  const cursor = z
    .string()
    .regex(/^\d{4}-\d\d-\d\d[T ][\d:.]+Z?\|[\w-]{1,36}$/)
    .optional()
    .parse(params.get("cursor") || undefined);
  const from = `FROM payment_request_details d JOIN payment_exceptions e ON e.id=d.exception_id
 JOIN orders o ON o.id=d.order_id JOIN chefs c ON c.id=o.chef_id
 LEFT JOIN refund_followups f ON f.exception_id=e.id ${REFUND_CASE_JOIN} WHERE o.user_id=?`;
  const counts = await rows<{ group_id: string; count: number }>(
    `SELECT ${groupSQL} group_id,COUNT(*) count ${from} GROUP BY group_id`,
    [user.id],
  );
  const byGroup = { active: 0, confirm: 0, history: 0 };
  for (const c of counts)
    byGroup[c.group_id as keyof typeof byGroup] = Number(c.count);
  const selected = tab || (byGroup.confirm ? "confirm" : "active");
  const ids =
    params.has("ids") && !id
      ? z
          .array(z.string().regex(/^[A-Za-z0-9_-]{1,36}$/))
          .min(1)
          .max(100)
          .parse(params.get("ids")!.split(","))
      : null;
  const args: unknown[] = [user.id];
  let where = id
    ? " AND e.id=?"
    : ids
      ? " AND e.id IN (?)"
      : ` AND (${groupSQL})=?`;
  args.push(id || ids || selected);
  if (cursor && !id && !ids) {
    const [at, key] = cursor.split("|");
    where += " AND (e.created_at<? OR (e.created_at=? AND e.id<?))";
    args.push(
      at.replace("T", " ").replace("Z", ""),
      at.replace("T", " ").replace("Z", ""),
      key,
    );
  }
  const list = await rows<Case>(
    `SELECT e.id,e.order_id,e.amount,e.kind,e.note,e.status,e.created_at,o.code,c.name chef_name,o.chef_id,${groupSQL} group_id,
 d.contact_phone,d.resolution_note,d.resolution_type,d.evidence_asset_id,d.submitted_at,d.review_note,d.reviewed_at,
 ${REFUND_CASE_FIELDS},${FOLLOWUP_FIELDS} ${from}${where} ORDER BY e.created_at DESC,e.id DESC LIMIT ${id ? 1 : ids ? 100 : 21}`,
    args,
  );
  if (id && !list.length)
    throw new AppError("Không tìm thấy yêu cầu của bạn.", 404);
  const hasMore = !ids && list.length > 20;
  const data = ids ? list : list.slice(0, 20);
  if (id) {
    const events = await rows<Case>(
      "SELECT id,actor_role,action,detail,created_at FROM refund_case_events WHERE exception_id=? ORDER BY created_at,id",
      [id],
    );
    // Internal contact notes are never exposed to customers or chefs.
    list[0].events = events
      .filter((e) =>
        ["RECEIPT", "DISPUTE", "SUBMIT", "REVIEW", "DISPUTE_REVIEW"].includes(
          e.action,
        ),
      )
      .map((e) => ({
        ...e,
        detail:
          e.action === "DISPUTE_REVIEW"
            ? { note: "Admin đã cập nhật kết quả kiểm tra." }
            : e.action === "REVIEW"
              ? { note: "Admin đã kiểm tra bằng chứng." }
              : e.detail,
      }));
  }
  const last = data.at(-1);
  return {
    enabled: true,
    items: data,
    counts: byGroup,
    tab: id ? list[0].group_id : selected,
    nextCursor: hasMore && last ? last.created_at + "|" + last.id : null,
    serverNow: new Date().toISOString(),
  };
}
export async function adminRefundHistory(user: Actor, id: string) {
  await ensurePaymentRequestSchema();
  return transaction(async (db) => {
    await activeRefundActor(user, db, "admin");
    const { value, order } = await lockRefundCase(user, id, db);
    const [impact] = await rows(
      "SELECT COUNT(*) active_orders,COALESCE(SUM(EXISTS(SELECT 1 FROM order_delivery d WHERE d.order_id=o.id AND d.service_date>DATE(TIMESTAMPADD(HOUR,7,UTC_TIMESTAMP())))),0) future_orders FROM orders o WHERE o.chef_id=? AND o.status IN ('PLACED','PAID','ACCEPTED','PREPARING','DELIVERING','DELIVERED')",
      [order.chef_id],
      db,
    );
    const [pending] = await rows(
      "SELECT COUNT(*) requests FROM payment_request_details d JOIN payment_exceptions e ON e.id=d.exception_id JOIN orders o ON o.id=d.order_id WHERE o.chef_id=? AND e.status IN ('OPEN','REVIEW')",
      [order.chef_id],
      db,
    );
    return {
      value,
      impact: { ...impact, ...pending },
      events: await rows(
        "SELECT id,actor_id,actor_role,action,detail,created_at FROM refund_case_events WHERE exception_id=? ORDER BY created_at,id",
        [id],
        db,
      ),
    };
  });
}
export async function processRefundContactReminders() {
  await ensurePaymentRequestSchema();
  const list = await rows<{
    order_id: string;
    exception_id: string;
  }>(`SELECT d.order_id,cr.exception_id FROM refund_case_reviews cr
 JOIN payment_request_details d ON d.exception_id=cr.exception_id JOIN payment_exceptions e ON e.id=cr.exception_id
 WHERE cr.next_contact_at<=UTC_TIMESTAMP(3) AND cr.reminded_at IS NULL AND (e.status IN ('OPEN','REVIEW') OR cr.disputed=TRUE) LIMIT 30`);
  for (const c of list)
    await transaction(async (db) => {
      await rows(
        "SELECT id FROM orders WHERE id=? FOR UPDATE",
        [c.order_id],
        db,
      );
      const changed = await exec(
        "UPDATE refund_case_reviews cr JOIN payment_exceptions e ON e.id=cr.exception_id SET cr.reminded_at=? WHERE cr.exception_id=? AND cr.next_contact_at<=UTC_TIMESTAMP(3) AND cr.reminded_at IS NULL AND (e.status IN ('OPEN','REVIEW') OR cr.disputed=TRUE)",
        [sqlDate(), c.exception_id],
        db,
      );
      if (changed.affectedRows) {
        const [reminder] = await rows<{ next_contact_at: string }>(
          "SELECT next_contact_at FROM refund_case_reviews WHERE exception_id=?",
          [c.exception_id],
          db,
        );
        await activityChanged(
          db,
          "payments",
          c.exception_id,
          "contact-due:" + reminder.next_contact_at,
        );
        await notifyOrderAdmins(
          db,
          c.order_id,
          "REFUND_CONTACT_DUE",
          "Đến giờ liên hệ lại",
          "Một hồ sơ hoàn tiền đã đến giờ hẹn. Kiểm tra trước khi liên hệ.",
          "/admin?tab=payments&request=" + c.exception_id,
        );
      }
    });
  return list.length;
}
