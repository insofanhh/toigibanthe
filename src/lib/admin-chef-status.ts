import { randomUUID } from "node:crypto";
import { z } from "zod";
import { rows, exec, transaction, sqlDate } from "./db";
import type { Actor } from "./domain";
import { AppError } from "./http";
import { ensureUserAccountSchema } from "./user-account-schema";
import {
  ensureChefApplicationAlertSchema,
  seeApprovedChefApplications,
} from "./admin-chef-application-alerts";
import { ensurePaymentRequestSchema } from "./payment-request-store";
import { refundHold } from "./refund-store";
import { lockRefundCase, recordCaseEvent } from "./refund-cases";
import { notify } from "./notifications";
import { analyticsLive } from "./analytics";
import { catalogChanged } from "./preorders";
export async function setAdminChefStatus(
  user: Actor,
  id: string,
  raw: unknown,
) {
  const b = z
    .object({
      status: z.enum(["approved", "rejected", "needs_changes", "suspended"]),
      reason: z.string().trim().max(1000).default(""),
      sourceRequestId: z.string().uuid().optional(),
      expectedStatus: z.string().optional(),
      emergency: z.boolean().default(false),
      requestKey: z.string().min(8).max(100).optional(),
    })
    .parse(raw);
  if (b.status !== "approved" && b.reason.length < 3)
    throw new AppError("Nhập lý do ít nhất 3 ký tự.");
  await ensureUserAccountSchema();
  await ensurePaymentRequestSchema();
  if (b.status === "approved") await ensureChefApplicationAlertSchema();
  await transaction(async (db) => {
    // Serialize with account locking, role changes and soft deletion.
    await exec(
      "INSERT IGNORE INTO platform_settings (id,value) VALUES ('account-access-lock',JSON_OBJECT())",
      [],
      db,
    );
    await rows(
      "SELECT id FROM platform_settings WHERE id='account-access-lock' FOR UPDATE",
      [],
      db,
    );
    const [admin] = await rows<{ role: string; active: number }>(
      "SELECT role,active FROM users WHERE id=? FOR UPDATE",
      [user.id],
      db,
    );
    if (!admin || admin.role !== "admin" || !admin.active)
      throw new AppError(
        "Quyền quản trị của bạn đã thay đổi. Hãy đăng nhập lại.",
        403,
      );
    const c = (
      await rows<{ id: string; user_id: string; name: string; status: string }>(
        "SELECT id,user_id,name,status FROM chefs WHERE id=? FOR UPDATE",
        [id],
        db,
      )
    )[0];
    if (!c) throw new AppError("Không tìm thấy bếp.", 404);
    if (b.sourceRequestId) {
      const { order, value } = await lockRefundCase(
        user,
        b.sourceRequestId,
        db,
      );
      if (order.chef_id !== c.id)
        throw new AppError("Yêu cầu không thuộc bếp này.", 409);
      if (b.requestKey) {
        const [prior] = await rows<{ action: string; detail: any }>(
          "SELECT action,detail FROM refund_case_events WHERE exception_id=? AND actor_id=? AND request_key=? FOR UPDATE",
          [b.sourceRequestId, user.id, b.requestKey],
          db,
        );
        if (prior) {
          const data =
            typeof prior.detail === "string"
              ? JSON.parse(prior.detail)
              : prior.detail;
          if (
            prior.action !== "CHEF_STATUS" ||
            data.status !== b.status ||
            data.reason !== b.reason ||
            data.emergency !== b.emergency
          )
            throw new AppError("Khóa thao tác đã dùng cho nội dung khác.", 409);
          return;
        }
      }
      if (!["OPEN", "REVIEW"].includes(value.status) && !value.disputed)
        throw new AppError("Yêu cầu đã đóng. Vui lòng kiểm tra lại.", 409);
      if (b.status !== "suspended" && b.status !== "approved")
        throw new AppError("Chỉ tạm dừng hoặc mở lại từ đối soát.", 400);
      if (!b.emergency && b.status === "suspended") {
        const [warning] = await rows(
          "SELECT id FROM refund_case_events WHERE exception_id=? AND action='WARNING' LIMIT 1",
          [b.sourceRequestId],
          db,
        );
        if (!warning)
          throw new AppError("Gửi cảnh báo trước khi tạm dừng bếp.", 409);
      }
      if (b.status === "suspended" && !b.emergency) {
        const [contact] = await rows(
          "SELECT id FROM refund_case_events WHERE exception_id=? AND action='CONTACT' AND JSON_UNQUOTE(JSON_EXTRACT(detail,'$.party'))='chef' AND (JSON_UNQUOTE(JSON_EXTRACT(detail,'$.outcome')) IN ('NO_ANSWER','INVALID_PHONE','REFUSED') OR (JSON_UNQUOTE(JSON_EXTRACT(detail,'$.outcome'))='PROMISED' AND JSON_UNQUOTE(JSON_EXTRACT(detail,'$.nextContactAt'))<=?)) LIMIT 1",
          [b.sourceRequestId, new Date().toISOString()],
          db,
        );
        if (!contact)
          throw new AppError(
            "Ghi kết quả liên hệ bếp trước khi tạm dừng hoặc chọn can thiệp khẩn cấp.",
            409,
          );
      }
    }
    if (b.expectedStatus && b.expectedStatus !== c.status)
      throw new AppError(
        "Trạng thái bếp vừa thay đổi. Tải lại để kiểm tra.",
        409,
      );
    if (b.status === c.status && b.status === "suspended") return;
    if (b.status === "approved") {
      const [owner] = await rows<{ active: number }>(
        "SELECT active FROM users WHERE id=? FOR UPDATE",
        [c.user_id],
        db,
      );
      const [deleted] = await rows(
        "SELECT user_id FROM user_account_details WHERE user_id=? AND deleted_at IS NOT NULL",
        [c.user_id],
        db,
      );
      if (deleted)
        throw new AppError(
          "Tài khoản chủ bếp đã bị xóa; không thể duyệt hoặc mở lại bếp.",
          409,
        );
      if (!owner || !owner.active)
        throw new AppError(
          "Tài khoản chủ bếp đang bị khóa. Hãy mở khóa tài khoản trong mục Users trước khi duyệt hoặc mở lại bếp.",
          409,
        );
    }
    if (b.status === "approved" && c.status === "suspended") {
      if (await refundHold(c.id, db))
        throw new AppError("Bếp còn khoản hoàn quá hạn chưa được duyệt.", 409);
      const [dispute] = await rows(
        "SELECT cr.exception_id FROM refund_case_reviews cr JOIN payment_request_details d ON d.exception_id=cr.exception_id JOIN orders o ON o.id=d.order_id WHERE o.chef_id=? AND cr.disputed=TRUE LIMIT 1",
        [c.id],
        db,
      );
      if (dispute)
        throw new AppError(
          "Bếp còn tranh chấp cần kết luận trước khi mở lại.",
          409,
        );
    }
    await exec(
      "UPDATE chefs SET status=?,rejection_reason=? WHERE id=?",
      [b.status, b.reason, id],
      db,
    );
    if (b.status === "approved") {
      await exec(
        'UPDATE users SET role="chef" WHERE id=? AND role<>"admin"',
        [c.user_id],
        db,
      );
      await seeApprovedChefApplications(db, c.id);
    }
    if (b.status === "suspended")
      await exec(
        "UPDATE kitchen_sessions SET is_open=FALSE WHERE chef_id=?",
        [id],
        db,
      );
    await notify(
      db,
      c.user_id,
      "system",
      "Hồ sơ bếp cập nhật",
      `${c.name}: ${b.status === "approved" ? "Đã được duyệt" : b.reason || "Vui lòng kiểm tra hồ sơ."}`,
      "/chef",
      {
        scope:
          b.status === "suspended" || c.status === "suspended"
            ? "chef"
            : "customer",
        eventType:
          b.status === "suspended" || c.status === "suspended"
            ? "REFUND_CHEF_STATUS"
            : "CHEF_APPLICATION",
      },
    );
    await exec(
      "INSERT INTO audit_logs VALUES (?,?,?,?,?,?)",
      [
        randomUUID(),
        user.id,
        "chef.status",
        id!,
        JSON.stringify({ ...b, previousStatus: c.status }),
        sqlDate(),
      ],
      db,
    );
    if (b.sourceRequestId)
      await recordCaseEvent(
        db,
        user,
        b.sourceRequestId,
        "CHEF_STATUS",
        { status: b.status, reason: b.reason, emergency: b.emergency },
        b.requestKey || randomUUID(),
      );
    await catalogChanged(db);
    await analyticsLive(db, id!);
  });

  return { ok: true };
}
