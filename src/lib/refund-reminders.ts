import { activityChanged } from "./admin-activity-alerts";
import { rows, exec, transaction, sqlDate, type DB } from "./db";
import { ensurePaymentRequestSchema } from "./payment-request-store";
import { ensureNotificationSchema } from "./notification-schema";
import { notify, notifyOrderAdmins } from "./notifications";
import { catalogChanged } from "./preorders";
import { AppError } from "./http";
import type { Actor } from "./domain";

type Pending = {
  id: string;
  code: string;
  user_id: string;
  chef_user_id: string;
  exception_id: string;
  status: string;
  mandatory: number;
  held: number;
  late: number;
  remind: number;
  escalated_at: string | null;
  help_at: string | null;
  receipt_response: string | null;
};

async function lockRequest(db: DB, orderId: string, now: Date) {
  // Same lock order as a submission or review. Recheck the stage after acquiring the lock.
  await rows("SELECT id FROM orders WHERE id=? FOR UPDATE", [orderId], db);
  const [r] = await rows<Pending>(
    `SELECT o.id,o.code,o.user_id,c.user_id chef_user_id,e.status,
    rr.response receipt_response,f.exception_id,f.mandatory,f.escalated_at,f.help_at,f.block_at<=? held,f.due_at<=? late,f.remind_at<=? remind
    FROM orders o JOIN chefs c ON c.id=o.chef_id JOIN payment_request_details d ON d.order_id=o.id
    JOIN payment_exceptions e ON e.id=d.exception_id JOIN refund_followups f ON f.exception_id=e.id LEFT JOIN refund_receipts rr ON rr.exception_id=e.id
    WHERE o.id=? AND f.due_at IS NOT NULL AND e.status IN ('OPEN','REVIEW') FOR UPDATE`,
    [sqlDate(now), sqlDate(now), sqlDate(now), orderId],
    db,
  );
  return r;
}

export async function requestRefundHelp(user: Actor, orderId: string) {
  await ensurePaymentRequestSchema();
  await ensureNotificationSchema();
  return transaction(async (db) => {
    const r = await lockRequest(db, orderId, new Date());
    if (!r || r.user_id !== user.id)
      throw new AppError("Không có yêu cầu đang xử lý của bạn.", 404);
    if (r.help_at) return { ok: true };
    await exec(
      "UPDATE refund_followups SET help_at=? WHERE exception_id=?",
      [sqlDate(), r.exception_id],
      db,
    );
    await activityChanged(db, "payments", r.exception_id, "HELP");
    await notifyOrderAdmins(
      db,
      r.id,
      "REFUND_HELP",
      "Khách cần hỗ trợ đối soát",
      `Đơn #${r.code} cần liên hệ khách để xác minh khoản tiền chưa nhận.`,
      "/admin?tab=payments&request=" + r.exception_id,
    );
    return { ok: true };
  });
}

async function sendReminder(db: DB, orderId: string, now: Date) {
  const r = await lockRequest(db, orderId, now);
  if (!r || r.escalated_at) return false;
  const href = "/orders/" + orderId,
    chef = r.status === "OPEN";
  if (!r.late) {
    if (!chef || !r.remind) return false;
    await exec(
      "UPDATE refund_followups SET remind_at=NULL WHERE exception_id=?",
      [r.exception_id],
      db,
    );
    await notify(
      db,
      r.chef_user_id,
      "order",
      r.mandatory ? "Nhắc hoàn tiền" : "Nhắc xử lý đối soát",
      `Đơn #${r.code} đã qua nửa thời hạn xử lý. ` +
        (r.receipt_response === "FULL"
          ? "Khách đã nhận đủ. Chỉ cần bổ sung bằng chứng, không chuyển thêm tiền."
          : r.mandatory
            ? "Hoàn tiền và gửi bằng chứng đúng hạn để tiếp tục nhận đơn mới."
            : "Hãy liên hệ khách và gửi bằng chứng."),
      href,
      { scope: "chef", eventType: "REFUND_REMINDER" },
    );
    return true;
  }
  await exec(
    "UPDATE refund_followups SET escalated_at=?,remind_at=NULL WHERE exception_id=?",
    [sqlDate(now), r.exception_id],
    db,
  );
  const [deadline] = await rows<{ due_at: string }>(
    "SELECT due_at FROM refund_followups WHERE exception_id=?",
    [r.exception_id],
    db,
  );
  await activityChanged(
    db,
    "payments",
    r.exception_id,
    "overdue:" + r.status + ":" + deadline.due_at,
  );
  if (chef) {
    await notify(
      db,
      r.chef_user_id,
      "order",
      r.held ? "Tạm ngừng nhận đơn mới" : "Đối soát quá hạn",
      `Đơn #${r.code} đã quá hạn. ` +
        (r.receipt_response === "FULL"
          ? "Khách đã nhận đủ. Nộp bằng chứng để Admin duyệt, không chuyển thêm."
          : r.held
            ? "Gửi bằng chứng hoàn tiền. Bếp được nhận đơn mới khi tất cả khoản quá hạn đã được duyệt."
            : "Hãy liên hệ khách và gửi bằng chứng."),
      href,
      { scope: "chef", eventType: "REFUND_OVERDUE" },
    );
    if (r.held) await catalogChanged(db);
  }
  await notifyOrderAdmins(
    db,
    orderId,
    chef ? "REFUND_OVERDUE" : "REFUND_REVIEW_OVERDUE",
    chef ? "Bếp quá hạn xử lý" : "Quá hạn duyệt bằng chứng",
    `Đơn #${r.code} cần hỗ trợ. ` +
      (r.held
        ? "Bếp đang tạm ngừng nhận đơn mới."
        : "Hãy kiểm tra và liên hệ khách."),
    "/admin?tab=payments&request=" + r.exception_id,
  );
  await notify(
    db,
    r.user_id,
    "order",
    "Đã báo quản trị viên",
    `Đơn #${r.code} đã quá hạn ${chef ? "chờ bếp xử lý" : "kiểm tra bằng chứng"}. Quản trị viên đã được thông báo để hỗ trợ bạn.`,
    href,
    { scope: "customer", eventType: "REFUND_ESCALATED" },
  );
  return true;
}

export async function processRefundReminders(
  now = new Date(),
  orderId?: string,
) {
  await ensurePaymentRequestSchema();
  await ensureNotificationSchema();
  const pending = await rows<{ order_id: string }>(
    `SELECT d.order_id FROM refund_followups f
    JOIN payment_request_details d ON d.exception_id=f.exception_id
    WHERE f.escalated_at IS NULL AND (f.remind_at<=? OR f.due_at<=?)
    ${orderId ? "AND d.order_id=?" : ""} ORDER BY f.due_at LIMIT 30`,
    [sqlDate(now), sqlDate(now), ...(orderId ? [orderId] : [])],
  );
  let sent = 0;
  for (const r of pending)
    if (await transaction((db) => sendReminder(db, r.order_id, now))) sent++;
  return sent;
}
